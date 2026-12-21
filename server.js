// ==========================================
// Server
//
// This file contains all of the code necessary for managing a
// WebCraft server on the Node.js platform.
// ==========================================

// Parameters
var WORLD_SX = 128;
var WORLD_SY = 128;
var WORLD_SZ = 32;
var WORLD_GROUNDHEIGHT = 16;
var SECONDS_BETWEEN_SAVES = 60;
var ADMIN_IP = process.env.ADMIN_IP || "";   // IP allowed to use /kick
var PORT = process.env.PORT || 3000;
var ONE_USER_PER_IP = process.env.ONE_USER_PER_IP != "false"; // set to "false" behind a reverse proxy

// Load modules
var modules = {};
modules.helpers = require( "./js/helpers.js" );
modules.blocks = require( "./js/blocks.js" );
modules.world = require( "./js/world.js" );
modules.network = require( "./js/network.js" );
modules.io = require( "socket.io" );
modules.fs = require( "fs" );
// util.log is deprecated (DEP0059), so use a small timestamped logger instead
function log( msg ) { console.log( new Date().toISOString() + " - " + msg ); }

// Set-up evil globals
global.Vector = modules.helpers.Vector;
global.BLOCK = modules.blocks.BLOCK;

// Create new empty world or load one from file
var world = new modules.world.World( WORLD_SX, WORLD_SY, WORLD_SZ );
log( "Creating world..." );
var loaded;
try {
	loaded = world.loadFromFile( "world" );
} catch ( e ) {
	// Never overwrite a save we couldn't read: stop so it can be recovered.
	log( "Could not load the world file: " + e.message );
	log( "Refusing to start so the save isn't overwritten. Move or fix the 'world' file and try again." );
	process.exit( 1 );
}
if ( loaded ) {
	log( "Loaded the world from file." );
} else {
	log( "Creating a new empty world." );
	world.createFlatWorld( WORLD_GROUNDHEIGHT );
	world.saveToFile( "world" );
}

// Start server
var server = new modules.network.Server( modules.io, 16, PORT );
server.setWorld( world );
server.setLogger( log );
server.setOneUserPerIp( ONE_USER_PER_IP );
log( "Waiting for clients..." );

// Chat commands
//
// Commands are split into a name and an argument, so "/tpfoo" is no longer
// treated as "/tp foo".

server.on( "chat", function( client, nickname, msg )
{
	if ( msg.charAt( 0 ) != "/" ) return false;

	var space = msg.indexOf( " " );
	var cmd = ( space == -1 ? msg : msg.substr( 0, space ) ).toLowerCase();
	var arg = space == -1 ? "" : msg.substr( space + 1 ).trim();

	if ( cmd == "/spawn" ) {
		server.setPos( client, world.spawnPoint.x, world.spawnPoint.y, world.spawnPoint.z );
		return true;
	} else if ( cmd == "/tp" ) {
		if ( arg.length == 0 ) {
			server.sendMessage( "Usage: /tp <player>", client );
			return true;
		}

		var target = server.findPlayerByName( arg );
		if ( target != null ) {
			server.setPos( client, target.x, target.y, target.z );
			server.sendMessage( nickname + " was teleported to " + target.nick + "." );
		} else {
			server.sendMessage( "Couldn't find that player!", client );
		}
		return true;
	} else if ( cmd == "/kick" ) {
		// Uses the same address lookup as the rest of the server. The old
		// check read client.handshake.address.address (socket.io 0.9 only),
		// which is undefined on current versions, so /kick never worked.
		if ( ADMIN_IP == "" || server.getIp( client ) != ADMIN_IP ) {
			server.sendMessage( "You're not allowed to do that!", client );
			return true;
		}

		var target = server.findPlayerByName( arg );
		if ( target != null ) {
			server.kick( target.socket, "Kicked by an admin" );
		} else {
			server.sendMessage( "Couldn't find that player!", client );
		}
		return true;
	} else if ( cmd == "/list" ) {
		var names = Object.keys( world.players );
		server.sendMessage( "Players: " + ( names.length ? names.join( ", " ) : "(none)" ), client );
		return true;
	} else {
		server.sendMessage( "Unknown command!", client );
		return true;
	}
} );

// Send a welcome message to new clients
server.on( "join", function( client, nickname )
{
	server.sendMessage( "Welcome! Enjoy your stay, " + nickname + "!", client );
	server.broadcastMessage( nickname + " joined the game.", client );
} );

// And let players know of a disconnecting user
server.on( "leave", function( nickname )
{
	server.sendMessage( nickname + " left the game." );
} );

// Periodical saves
setInterval( function()
{
	world.saveToFile( "world" );
	log( "Saved world to file." );
}, SECONDS_BETWEEN_SAVES * 1000 );