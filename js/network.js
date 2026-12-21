// ==========================================
// Network
//
// This class manages the connection between the client and the
// server and everything involved.
// ==========================================

// ==========================================
// Client
// ==========================================

// Constructor( socketio )
//
// Creates a new client using the specified socket interface.

function Client( socketio )
{
	this.io = socketio;
	this.eventHandlers = {};
	this.kicked = false;
}

// connect( uri, nickname )
//
// Connect to a server with the specified nickname.

Client.prototype.connect = function( uri, nickname )
{
	// "reconnect" was the socket.io 0.9 option name; 1.x+ uses "reconnection".
	// Both are passed so auto-reconnect stays off on any version (a reconnect
	// would re-send the world and stack a second renderer and game loop).
	var socket = this.socket = this.io.connect( uri, { reconnect: false, reconnection: false } );
	this.nickname = nickname;

	// Hook events
	var s = this;
	socket.on( "connect", function() { s.onConnection(); } );
	socket.on( "disconnect", function() { s.onDisconnection(); } );
	socket.on( "world", function( data ) { s.onWorld( data ); } );
	socket.on( "spawn", function( data ) { s.onSpawn( data ); } );
	socket.on( "setblock", function( data ) { s.onBlockUpdate( data ); } );
	socket.on( "msg", function( data ) { s.onMessage( data ); } );
	socket.on( "kick", function( data ) { s.onKick( data ); } );
	socket.on( "join", function( data ) { s.onPlayerJoin( data ); } );
	socket.on( "leave", function( data ) { s.onPlayerLeave( data ); } );
	socket.on( "player", function( data ) { s.onPlayerUpdate( data ); } );
	socket.on( "setpos", function( data ) { s.onPlayerSetPos( data ); } );
}

// setBlock( x, y, z, mat )
//
// Called to do a networked block update.

Client.prototype.setBlock = function( x, y, z, mat )
{
	this.socket.emit( "setblock", {
		x: x,
		y: y,
		z: z,
		mat: mat.id
	} );
}

// sendMessage( msg )
//
// Send a chat message.

Client.prototype.sendMessage = function( msg )
{
	this.socket.emit( "chat", {
		msg: msg
	} );
}

// updatePlayer()
//
// Sends the current player position and orientation to the server.

Client.prototype.updatePlayer = function()
{
	var player = this.world.localPlayer;

	this.socket.emit( "player", {
		x: player.pos.x,
		y: player.pos.y,
		z: player.pos.z,
		pitch: player.angles[0],
		yaw: player.angles[1]
	} );
}

// on( event, callback )
//
// Hooks an event.

Client.prototype.on = function( event, callback )
{
	this.eventHandlers[event] = callback;
}

// onConnection()
//
// Called when the client has connected.

Client.prototype.onConnection = function()
{
	if ( this.eventHandlers["connect"] ) this.eventHandlers.connect();

	this.socket.emit( "nickname", { nickname: this.nickname } );
}

// onDisconnection()
//
// Called when the client was disconnected.

Client.prototype.onDisconnection = function()
{
	if ( this.eventHandlers["disconnect"] ) this.eventHandlers.disconnect( this.kicked );
}

// onWorld( data )
//
// Called when the server has sent the world.

Client.prototype.onWorld = function( data )
{
	// Create world from string representation
	var world = this.world = new World( data.sx, data.sy, data.sz );
	world.createFromString( data.blocks );

	if ( this.eventHandlers["world"] ) this.eventHandlers.world( world );
}

// onSpawn( data )
//
// Called when the local player is spawned.

Client.prototype.onSpawn = function( data )
{
	// Set spawn point
	this.world.spawnPoint = new Vector( data.x, data.y, data.z );

	if ( this.eventHandlers["spawn"] ) this.eventHandlers.spawn();
}

// onBlockUpdate( data )
//
// Called when a block update is received from the server.

Client.prototype.onBlockUpdate = function( data )
{
	// Updates can arrive before the world has been received
	if ( !this.world ) return;

	var material = BLOCK.fromId( data.mat );
	if ( material == null ) return;
	if ( !this.world.inBounds( data.x, data.y, data.z ) ) return;

	if ( this.eventHandlers["block"] ) this.eventHandlers.block( data.x, data.y, data.z, this.world.blocks[data.x][data.y][data.z], material );

	this.world.setBlock( data.x, data.y, data.z, material );
}

// onMessage( data )
//
// Called when a message is received.

Client.prototype.onMessage = function( data )
{
	if ( data.type == "chat" ) {
		if ( this.eventHandlers["chat"] ) this.eventHandlers.chat( data.user, data.msg );
	} else if ( data.type == "generic" ) {
		if ( this.eventHandlers["message"] ) this.eventHandlers.message( data.msg );
	}
}

// onKick( data )
//
// Called when a kick message is received.

Client.prototype.onKick = function( data )
{
	this.kicked = true;
	if ( this.eventHandlers["kick"] ) this.eventHandlers.kick( data.msg );
}

// onPlayerJoin( data )
//
// Called when a new player joins the game.

Client.prototype.onPlayerJoin = function( data )
{
	if ( !this.world ) return;
	data.moving = false;
	data.lastMove = 0;
	data.aniframe = 0;
	this.world.players[data.nick] = data;
}

// onPlayerLeave( data )
//
// Called when a player has left the game.

Client.prototype.onPlayerLeave = function( data )
{
	if ( !this.world ) return;
	var pl = this.world.players[data.nick];
	if ( !pl ) return;

	if ( pl.nametag && this.world.renderer ) {
		this.world.renderer.gl.deleteBuffer( pl.nametag.model );
		this.world.renderer.gl.deleteTexture( pl.nametag.texture );
	}

	delete this.world.players[data.nick];
}

// onPlayerUpdate( data )
//
// Called when the server has sent updated player info.

Client.prototype.onPlayerUpdate = function( data )
{
	if ( !this.world ) return;

	var pl = this.world.players[data.nick];
	if ( !pl ) return;

	// Remember when the player last moved; the renderer treats them as
	// moving for 100 ms afterwards. This replaces one setTimeout per update,
	// where older timers switched the walk animation off mid-walk.
	if ( Math.abs(data.x - pl.x) > 0.1 ||
		 Math.abs(data.y - pl.y) > 0.1 ||
		 Math.abs(data.z - pl.z) > 0.1)
	{
		pl.lastMove = Date.now();
	}

	pl.x = data.x;
	pl.y = data.y;
	pl.z = data.z;
	pl.pitch = data.pitch;
	pl.yaw = data.yaw;
}

// onPlayerSetPos( data )
//
// Called when the server wants to set the position of the local player.

Client.prototype.onPlayerSetPos = function( data )
{
	if ( !this.world || !this.world.localPlayer ) return;
	this.world.localPlayer.pos = new Vector( data.x, data.y, data.z );
	this.world.localPlayer.velocity = new Vector( 0, 0, 0 );
}

// ==========================================
// Server
// ==========================================

// isObject( v ), isInt( v ), isFiniteNum( v )
//
// Payload validation helpers. Every handler checks its payload with these
// before touching it: a missing or malformed payload used to throw inside
// a socket.io handler, which crashed the whole Node process.

function isObject( v ) { return v !== null && typeof( v ) == "object"; }
function isInt( v ) { return typeof( v ) == "number" && isFinite( v ) && Math.floor( v ) === v; }
function isFiniteNum( v ) { return typeof( v ) == "number" && isFinite( v ); }

// Constructor( socketio, slots[, port] )
//
// Creates a new server listening for clients using the specified
// socket interface. Slots is an optional maximum amount of clients.

function Server( socketio, slots, port )
{
	var express = require( "express" );
	var path = require( "path" );
	var app = express();
	var http = require( "http" ).Server( app );

	// Only serve the client files. Serving "." exposed server.js,
	// the world save file and package.json to anyone.
	var root = path.join( __dirname, ".." );
	app.use( "/js", express.static( path.join( root, "js" ) ) );
	app.use( "/media", express.static( path.join( root, "media" ) ) );
	app.use( "/style", express.static( path.join( root, "style" ) ) );
	app.get( "/", function( req, res ) { res.redirect( "/multiplayer.html" ); } );
	app.get( "/multiplayer.html", function( req, res ) { res.sendFile( path.join( root, "multiplayer.html" ) ); } );
	app.get( "/singleplayer.html", function( req, res ) { res.sendFile( path.join( root, "singleplayer.html" ) ); } );

	var io = this.io = socketio( http );
	var s = this;

	io.sockets.on( "connection", function( socket ) { s.onConnection( socket ); } );

	this.eventHandlers = {};
	this.activeNicknames = {};
	this.activeAddresses = {};

	this.maxSlots = slots;
	this.usedSlots = 0;

	this.oneUserPerIp = true;

	this.port = port || process.env.PORT || 3000;
	http.listen( this.port, function() {} );
}

// setWorld( world )
//
// Assign a world to be networked.

Server.prototype.setWorld = function( world )
{
	this.world = world;
}

// setLogger( fn )
//
// Assign a log function to output activity to.

Server.prototype.setLogger = function( fn )
{
	this.log = fn;
}

// setOneUserPerIp( enabled )
//
// Enable/disable the one user per ip rule.
// Turn this off when running behind a reverse proxy, where every
// client appears to come from the proxy's address.

Server.prototype.setOneUserPerIp = function( enabled )
{
	this.oneUserPerIp = enabled;
}

// on( event, callback )
//
// Hooks an event.

Server.prototype.on = function( event, callback )
{
	this.eventHandlers[event] = callback;
}

// sendMessage( msg[, socket] )
//
// Send a generic message to a certain client or everyone
// who has joined the game.

Server.prototype.sendMessage = function( msg, socket )
{
	var obj = socket ? socket : this.io.to( "players" );
	obj.emit( "msg", {
		type: "generic",
		msg: msg
	} );
}

// broadcastMessage( msg, socket )
//
// Send a generic message to everyone who has joined, except for the
// specified client.

Server.prototype.broadcastMessage = function( msg, socket )
{
	socket.to( "players" ).emit( "msg", {
		type: "generic",
		msg: msg
	} );
}

// kick( socket, msg )
//
// Kick a client with the specified message.

Server.prototype.kick = function( socket, msg )
{
	if ( this.log ) this.log( "Client " + this.getIp(socket) + " was kicked (" + msg + ")." );

	if ( socket._nickname != null )
		this.sendMessage( socket._nickname + " was kicked (" + msg + ")." );

	socket.emit( "kick", {
		msg: msg
	} );
	socket.disconnect();
}

// setPos( socket, x, y, z )
//
// Request a client to change their position.

Server.prototype.setPos = function( socket, x, y, z )
{
	// Record the move so the teleport check in onPlayerUpdate accepts it
	var pl = socket._nickname != null ? this.world.players[socket._nickname] : null;
	if ( pl ) {
		pl.x = x;
		pl.y = y;
		pl.z = z;
		pl.teleporting = true;
	}

	socket.emit( "setpos", {
		x: x,
		y: y,
		z: z
	} );
}

// findPlayerByName( name )
//
// Attempts to find a player by their nickname. An exact
// (case-insensitive) match wins over a partial match.
// An empty name matches nobody.

Server.prototype.findPlayerByName = function( name )
{
	name = ( name || "" ).trim().toLowerCase();
	if ( name.length == 0 ) return null;

	var partial = null;
	for ( var p in this.world.players ) {
		var lower = p.toLowerCase();
		if ( lower == name ) return this.world.players[p];
		if ( partial == null && lower.indexOf( name ) != -1 ) partial = this.world.players[p];
	}
	return partial;
}

// onConnection( socket )
//
// Called when a new client has connected.

Server.prototype.onConnection = function( socket )
{
	var ip = this.getIp( socket );
	if ( this.log ) this.log( "Client " + ip + " connected to the server." );

	// Check if a slot limit is active
	if ( this.maxSlots != null && this.usedSlots >= this.maxSlots ) {
		this.kick( socket, "The server is full!" );
		return;
	}

	// Prevent people from blocking the server with multiple open clients
	if ( this.activeAddresses[ip] && this.oneUserPerIp )
	{
		this.kick( socket, "Multiple clients connecting from the same IP address!" );
		return;
	}
	this.activeAddresses[ip] = true;
	this.usedSlots++;

	// Hook events. Each handler is wrapped so that an unexpected exception
	// is logged instead of taking the whole server down.
	var s = this;
	function guard( fn ) {
		return function( data ) {
			try {
				fn.call( s, socket, data );
			} catch ( e ) {
				if ( s.log ) s.log( "Error handling message from " + ip + ": " + ( e && e.stack ? e.stack : e ) );
			}
		};
	}
	socket.on( "nickname", guard( this.onNickname ) );
	socket.on( "setblock", guard( this.onBlockUpdate ) );
	socket.on( "chat", guard( this.onChatMessage ) );
	socket.on( "player", guard( this.onPlayerUpdate ) );
	socket.on( "disconnect", guard( this.onDisconnect ) );
}

// onNickname( socket, nickname )
//
// Called when a client has sent their nickname.

Server.prototype.onNickname = function( socket, data )
{
	if ( !isObject( data ) || typeof( data.nickname ) != "string" ) return false;

	// Prevent people from changing their username
	if ( socket._nickname != null ) return false;

	// Validate the *final* nickname: trimmed and escaped. Checking the raw
	// string allowed all-space names and names longer than 15 characters.
	var nickname = this.sanitiseInput( data.nickname );
	if ( nickname.length == 0 || data.nickname.trim().length > 15 || nickname.length > 60 ) {
		this.kick( socket, "Nicknames must be 1 to 15 characters long." );
		return;
	}

	for ( var n in this.activeNicknames ) {
		if ( n.toLowerCase() == nickname.toLowerCase() ) {
			this.kick( socket, "That username is already in use!" );
			return;
		}
	}

	if ( this.log ) this.log( "Client " + this.getIp(socket) + " is now known as " + nickname + "." );

	// Store the sanitised name: onDisconnect deletes socket._nickname, so
	// storing the raw name meant names with < > or quotes were never freed.
	this.activeNicknames[nickname] = true;

	// Associate nickname with socket
	socket._nickname = nickname;

	if ( this.eventHandlers["join"] ) this.eventHandlers.join( socket, nickname );

	// Send world to client
	var world = this.world;

	socket.emit( "world", {
		sx: world.sx,
		sy: world.sy,
		sz: world.sz,
		blocks: world.toNetworkString()
	} );

	// Spawn client
	socket.emit( "spawn", {
		x: world.spawnPoint.x,
		y: world.spawnPoint.y,
		z: world.spawnPoint.z
	} );

	// Tell client about other players
	for ( var p in this.world.players )
	{
		var pl = this.world.players[p];

		socket.emit( "join", {
			nick: p,
			x: pl.x,
			y: pl.y,
			z: pl.z,
			pitch: pl.pitch,
			yaw: pl.yaw
		} );
	}

	// Inform other players
	socket.to( "players" ).emit( "join", {
		nick: nickname,
		x: world.spawnPoint.x,
		y: world.spawnPoint.y,
		z: world.spawnPoint.z,
		pitch: 0,
		yaw: 0
	} );

	// Only joined clients receive game broadcasts. Sockets that hadn't sent
	// a nickname yet used to get block updates before having a world, and
	// crashed reading this.world.blocks.
	socket.join( "players" );

	// Add player to world
	world.players[nickname] = {
		socket: socket,
		nick: nickname,
		lastBlockCheck: Date.now(),
		blocks: 0,
		x: world.spawnPoint.x,
		y: world.spawnPoint.y,
		z: world.spawnPoint.z,
		pitch: 0,
		yaw: 0
	};
}

// onBlockUpdate( socket, data )
//
// Called when a client wants to change a block.

var MAX_REACH = 8;           // blocks; client picking range is +-4 per axis
var SPAWN_PROTECTION = 10;   // blocks
var MAX_BLOCKS_PER_WINDOW = 5;
var BLOCK_WINDOW_MS = 100;

Server.prototype.onBlockUpdate = function( socket, data )
{
	var world = this.world;

	// Only joined players may change blocks
	if ( socket._nickname == null ) return false;
	var pl = world.players[socket._nickname];
	if ( !pl ) return false;

	// Coordinates must be whole numbers inside the world. typeof "number"
	// alone let through 1.5 (which wrote a stray "1.5" property into the
	// block array and was broadcast to everyone) and NaN.
	if ( !isObject( data ) || !isInt( data.x ) || !isInt( data.y ) || !isInt( data.z ) || !isInt( data.mat ) ) return false;
	if ( !world.inBounds( data.x, data.y, data.z ) ) return false;

	// Spawn protection
	var sp = world.spawnPoint;
	if ( Math.sqrt( (data.x-sp.x)*(data.x-sp.x) + (data.y-sp.y)*(data.y-sp.y) + (data.z-sp.z)*(data.z-sp.z) ) < SPAWN_PROTECTION ) return false;

	// Reach check: players could previously edit any block in the world
	var cx = data.x + 0.5, cy = data.y + 0.5, cz = data.z + 0.5;
	if ( Math.sqrt( (cx-pl.x)*(cx-pl.x) + (cy-pl.y)*(cy-pl.y) + (cz-(pl.z+1.7))*(cz-(pl.z+1.7)) ) > MAX_REACH ) return false;

	var material = BLOCK.fromId( data.mat );
	if ( material == null || ( !material.spawnable && material != BLOCK.AIR ) ) return false;

	// Rate limit BEFORE changing anything. It used to run after setBlock, so
	// the block that triggered the kick was changed on the server but never
	// sent to clients, putting the server and clients out of sync.
	var now = Date.now();
	if ( now > pl.lastBlockCheck + BLOCK_WINDOW_MS ) {
		pl.lastBlockCheck = now;
		pl.blocks = 0;
	}
	pl.blocks++;
	if ( pl.blocks > MAX_BLOCKS_PER_WINDOW ) {
		this.kick( socket, "Block spamming." );
		return;
	}

	world.setBlock( data.x, data.y, data.z, material );

	this.io.to( "players" ).emit( "setblock", {
		x: data.x,
		y: data.y,
		z: data.z,
		mat: data.mat
	} );
}

// onChatMessage( socket, data )
//
// Called when a client sends a chat message.

Server.prototype.onChatMessage = function( socket, data )
{
	if ( !isObject( data ) || typeof( data.msg ) != "string" || data.msg.trim().length == 0 || data.msg.length > 100 ) return false;

	// Check if the user has authenticated themselves before allowing them to send messages
	if ( socket._nickname == null ) return false;

	var msg = this.sanitiseInput( data.msg );

	if ( this.log ) this.log( "<" + socket._nickname + "> " + msg );

	var callback = false;
	if ( this.eventHandlers["chat"] ) callback = this.eventHandlers.chat( socket, socket._nickname, msg );

	if ( !callback )
	{
		this.io.to( "players" ).emit( "msg", {
			type: "chat",
			user: socket._nickname,
			msg: msg
		} );
	}
}

// onPlayerUpdate( socket, data )
//
// Called when a client sends a position/orientation update.

function normaliseAngle( ang )
{
	ang = ang % (Math.PI*2);
	if ( ang < 0 ) ang = Math.PI*2 + ang;
	return ang;
}

// angleDiff( a, b )
//
// Smallest absolute difference between two angles, handling wrap-around.
// A plain abs(a - b) treated 0.1 and 6.2 rad as far apart, so players
// near the 0/2pi seam were wrongly culled and appeared frozen.

function angleDiff( a, b )
{
	var d = Math.abs( normaliseAngle( a ) - normaliseAngle( b ) );
	return d > Math.PI ? Math.PI*2 - d : d;
}

var MAX_MOVE_PER_UPDATE = 10; // blocks; rejects teleport hacks

Server.prototype.onPlayerUpdate = function( socket, data )
{
	if ( !isObject( data ) ) return false;
	if ( !isFiniteNum( data.x ) || !isFiniteNum( data.y ) || !isFiniteNum( data.z ) ) return false;
	if ( !isFiniteNum( data.pitch ) || !isFiniteNum( data.yaw ) ) return false;

	// Check if the user has authenticated themselves before allowing them to send updates
	if ( socket._nickname == null ) return false;
	var pl = this.world.players[socket._nickname];
	if ( !pl ) return false;

	// Reject impossible jumps in position (teleport hacks). Legitimate
	// teleports (/tp, /spawn) go through setPos, which records them here.
	var dx = data.x - pl.x, dy = data.y - pl.y, dz = data.z - pl.z;
	if ( !pl.teleporting && Math.sqrt( dx*dx + dy*dy + dz*dz ) > MAX_MOVE_PER_UPDATE ) {
		this.setPos( socket, pl.x, pl.y, pl.z );
		return false;
	}
	pl.teleporting = false;

	pl.x = data.x;
	pl.y = data.y;
	pl.z = data.z;
	pl.pitch = data.pitch;
	pl.yaw = data.yaw;

	// Forward update to other players that can see this player
	for ( var p in this.world.players ) {
		var tpl = this.world.players[p];
		if ( tpl.socket == socket ) continue;

		var ang = Math.PI + Math.atan2( tpl.y - pl.y, tpl.x - pl.x );
		var nyaw = Math.PI - tpl.yaw - Math.PI/2;
		var inFrustum = angleDiff( nyaw, ang ) < Math.PI/2;

		if ( inFrustum )
		{
			tpl.socket.volatile.emit( "player", {
				nick: socket._nickname,
				x: pl.x,
				y: pl.y,
				z: pl.z,
				pitch: pl.pitch,
				yaw: pl.yaw
			} );
		}
	}
}

// onDisconnect( socket, data )
//
// Called when a client has disconnected.

Server.prototype.onDisconnect = function( socket )
{
	if ( this.log ) this.log( "Client " + this.getIp(socket) + " disconnected." );

	this.usedSlots--;
	delete this.activeAddresses[this.getIp(socket)];

	if ( socket._nickname != null )
	{
		delete this.activeNicknames[socket._nickname];
		delete this.world.players[socket._nickname];

		// Inform other players
		socket.to( "players" ).emit( "leave", {
			nick: socket._nickname
		} );

		if ( this.eventHandlers["leave"] )
			this.eventHandlers.leave( socket._nickname );
	}
}

// sanitiseInput( str )
//
// Escapes HTML special characters so user text can be shown with innerHTML.
// The old version turned backslashes into "&quot" (no semicolon) and left
// & and " unescaped.

Server.prototype.sanitiseInput = function( str )
{
	return String( str ).trim()
		.replace( /&/g, "&amp;" )
		.replace( /</g, "&lt;" )
		.replace( />/g, "&gt;" )
		.replace( /"/g, "&quot;" )
		.replace( /'/g, "&#39;" );
}

// getIp( socket )
//
// Returns the client's address. socket.handshake.address works on
// socket.io 1.x and later; the 0.9-style handshake.address.address
// used in server.js does not.

Server.prototype.getIp = function( socket )
{
	return socket.handshake.address;
}

// Export to node.js
if ( typeof( exports ) != "undefined" )
{
	exports.Server = Server;
}
