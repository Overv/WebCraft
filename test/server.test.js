// ==========================================
// Server tests
//
// Starts the real server in a temporary folder and checks the fixes
// listed in FIXES.md. Run with: npm test
// ==========================================

var assert = require( "assert" );
var path = require( "path" );
var fs = require( "fs" );
var os = require( "os" );
var http = require( "http" );
var spawn = require( "child_process" ).spawn;
var ioClient = require( "socket.io-client" );

var ROOT = path.join( __dirname, ".." );
var PORT = 3100 + Math.floor( Math.random() * 500 );
var URL = "http://localhost:" + PORT;

function sleep( ms ) { return new Promise( function( r ) { setTimeout( r, ms ); } ); }

function startServer( cwd, env ) {
	var proc = spawn( process.execPath, [ path.join( ROOT, "server.js" ) ], {
		cwd: cwd,
		env: Object.assign( {}, process.env, { PORT: String( PORT ), ONE_USER_PER_IP: "false" }, env || {} )
	} );
	proc.output = "";
	proc.stdout.on( "data", function( d ) { proc.output += d; } );
	proc.stderr.on( "data", function( d ) { proc.output += d; } );
	proc.exited = new Promise( function( r ) { proc.on( "exit", function( code ) { proc.exitCode_ = code; r( code ); } ); } );
	return proc;
}

function httpStatus( p ) {
	return new Promise( function( resolve, reject ) {
		http.get( URL + p, function( res ) { res.resume(); resolve( res.statusCode ); } ).on( "error", reject );
	} );
}

function connect() {
	return new Promise( function( resolve, reject ) {
		var s = ioClient( URL, { reconnection: false, forceNew: true } );
		s.on( "connect", function() { resolve( s ); } );
		s.on( "connect_error", reject );
	} );
}

function waitFor( socket, event, ms ) {
	return new Promise( function( resolve ) {
		var t = setTimeout( function() { resolve( null ); }, ms || 1000 );
		socket.once( event, function( d ) { clearTimeout( t ); resolve( d ); } );
	} );
}

async function join( name ) {
	var s = await connect();
	var world = waitFor( s, "world", 3000 );
	s.emit( "nickname", { nickname: name } );
	var w = await world;
	return { socket: s, world: w };
}

async function moveTo( s, from, to ) {
	// Walk in steps under the server's teleport limit
	var steps = 4;
	for ( var i = 1; i <= steps; i++ ) {
		var f = i / steps;
		s.emit( "player", { x: from[0] + ( to[0] - from[0] ) * f, y: from[1] + ( to[1] - from[1] ) * f, z: from[2] + ( to[2] - from[2] ) * f, pitch: 0, yaw: 0 } );
		await sleep( 30 );
	}
}

var results = [];
async function test( name, fn ) {
	try {
		await fn();
		results.push( [ "PASS", name ] );
	} catch ( e ) {
		results.push( [ "FAIL", name + " -- " + ( e && e.message ) ] );
	}
}

async function main() {
	var dir = fs.mkdtempSync( path.join( os.tmpdir(), "webcraft-test-" ) );
	var server = startServer( dir );
	await sleep( 1500 );

	await test( "malformed payloads don't crash the server", async function() {
		var s = await connect();
		s.emit( "nickname" );
		s.emit( "nickname", 42 );
		s.emit( "nickname", { nickname: { length: 3 } } );
		s.emit( "setblock" );
		s.emit( "chat" );
		s.emit( "player" );
		s.emit( "player", null );
		await sleep( 300 );
		assert.strictEqual( server.exitCode_, undefined, "server exited:\n" + server.output );
		s.close();
		assert.strictEqual( await httpStatus( "/multiplayer.html" ), 200 );
	} );

	await test( "only client files are served", async function() {
		assert.strictEqual( await httpStatus( "/server.js" ), 404 );
		assert.strictEqual( await httpStatus( "/world" ), 404 );
		assert.strictEqual( await httpStatus( "/package.json" ), 404 );
		assert.strictEqual( await httpStatus( "/js/world.js" ), 200 );
		assert.strictEqual( await httpStatus( "/style/main.css" ), 200 );
		assert.strictEqual( await httpStatus( "/singleplayer.html" ), 200 );
	} );

	await test( "blank and over-long nicknames are rejected", async function() {
		var s = await connect();
		var kick = waitFor( s, "kick" );
		s.emit( "nickname", { nickname: "     " } );
		assert.ok( await kick, "all-space nickname was accepted" );
		s.close();

		s = await connect();
		kick = waitFor( s, "kick" );
		s.emit( "nickname", { nickname: "abcdefghijklmnop" } );
		assert.ok( await kick, "16-character nickname was accepted" );
		s.close();
	} );

	await test( "nicknames with < > are freed after leaving", async function() {
		var a = await join( "a<b>" );
		assert.ok( a.world, "first join failed" );
		a.socket.close();
		await sleep( 300 );
		var b = await join( "a<b>" );
		assert.ok( b.world, "name was still marked as in use" );
		b.socket.close();
	} );

	await test( "block updates: reach, integer coords, broadcast", async function() {
		var p = await join( "builder" );
		var watcher = await join( "watcher" );
		await moveTo( p.socket, [ 64.5, 64.5, 16 ], [ 64.5, 76.5, 16 ] );

		// Fractional coordinates are rejected
		var got = waitFor( watcher.socket, "setblock", 400 );
		p.socket.emit( "setblock", { x: 64, y: 78, z: 15.5, mat: 0 } );
		assert.strictEqual( await got, null, "fractional z was accepted" );

		// Out of reach is rejected
		got = waitFor( watcher.socket, "setblock", 400 );
		p.socket.emit( "setblock", { x: 64, y: 120, z: 15, mat: 0 } );
		assert.strictEqual( await got, null, "far-away block was accepted" );

		// A normal edit in reach is broadcast to other players
		got = waitFor( watcher.socket, "setblock", 1000 );
		p.socket.emit( "setblock", { x: 64, y: 78, z: 15, mat: 0 } );
		var upd = await got;
		assert.ok( upd && upd.x == 64 && upd.y == 78 && upd.z == 15, "valid edit wasn't broadcast" );

		p.socket.close();
		watcher.socket.close();
	} );

	await test( "unjoined sockets get no block updates", async function() {
		var p = await join( "builder2" );
		var lurker = await connect();
		await moveTo( p.socket, [ 64.5, 64.5, 16 ], [ 64.5, 76.5, 16 ] );
		var got = waitFor( lurker, "setblock", 500 );
		p.socket.emit( "setblock", { x: 65, y: 78, z: 15, mat: 0 } );
		assert.strictEqual( await got, null, "a socket that never joined received a block update" );
		p.socket.close();
		lurker.close();
	} );

	await test( "unknown commands aren't broadcast as chat", async function() {
		var a = await join( "talker" );
		var b = await join( "listener" );
		var got = waitFor( b.socket, "msg", 400 );
		a.socket.emit( "chat", { msg: "/notacommand secret" } );
		var m = await got;
		assert.ok( m == null || m.type != "chat", "command text was broadcast to other players" );
		a.socket.close();
		b.socket.close();
	} );

	server.kill();
	await server.exited;

	await test( "a damaged save stops the server instead of being overwritten", async function() {
		var dir2 = fs.mkdtempSync( path.join( os.tmpdir(), "webcraft-test-" ) );
		var save = path.join( dir2, "world" );
		fs.writeFileSync( save, "64.5,64.5,16,abc" );
		var s2 = startServer( dir2 );
		var code = await Promise.race( [ s2.exited, sleep( 4000 ).then( function() { return "still running"; } ) ] );
		if ( code == "still running" ) s2.kill();
		assert.strictEqual( code, 1, "server didn't exit with an error" );
		assert.strictEqual( fs.readFileSync( save, "utf8" ), "64.5,64.5,16,abc", "the damaged save was overwritten" );
	} );

	await test( "saves keep the spawn point's .5", async function() {
		var dir3 = fs.mkdtempSync( path.join( os.tmpdir(), "webcraft-test-" ) );
		var s3 = startServer( dir3 );
		await sleep( 1500 );
		s3.kill();
		await s3.exited;
		var parts = fs.readFileSync( path.join( dir3, "world" ), "utf8" ).split( "," );
		assert.strictEqual( parts[0], "64.5" );
		assert.ok( !fs.existsSync( path.join( dir3, "world.tmp" ) ), "temporary save file left behind" );
	} );

	var failed = 0;
	results.forEach( function( r ) { console.log( r[0] + "  " + r[1] ); if ( r[0] == "FAIL" ) failed++; } );
	console.log( "\n" + ( results.length - failed ) + "/" + results.length + " passed" );
	process.exit( failed ? 1 : 0 );
}

main();
