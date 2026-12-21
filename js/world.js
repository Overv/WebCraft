// ==========================================
// World container
//
// This class contains the elements that make up the game world.
// Other modules retrieve information from the world or alter it
// using this class.
// ==========================================

// Constructor( sx, sy, sz )
//
// Creates a new world container with the specified world size.
// Up and down should always be aligned with the Z-direction.
//
// sx - World size in the X-direction.
// sy - World size in the Y-direction.
// sz - World size in the Z-direction.

function World( sx, sy, sz )
{
	// Initialise world array
	this.blocks = new Array( sx );
	for ( var x = 0; x < sx; x++ )
	{
		this.blocks[x] = new Array( sy );
		for ( var y = 0; y < sy; y++ )
		{
			this.blocks[x][y] = new Array( sz );
		}
	}
	this.sx = sx;
	this.sy = sy;
	this.sz = sz;
	
	this.players = {};
}

// createFlatWorld()
//
// Sets up the world so that the bottom half is filled with dirt
// and the top half with air.

World.prototype.createFlatWorld = function( height )
{
	this.spawnPoint = new Vector( this.sx / 2 + 0.5, this.sy / 2 + 0.5, height );
	
	for ( var x = 0; x < this.sx; x++ )
		for ( var y = 0; y < this.sy; y++ )
			for ( var z = 0; z < this.sz; z++ )
				this.blocks[x][y][z] = z < height ? BLOCK.DIRT : BLOCK.AIR;
}

// createFromString( str )
//
// Creates a world from a string representation.
// This is the opposite of toNetworkString().
//
// NOTE: The world must have already been created
// with the appropriate size!

World.prototype.createFromString = function( str )
{
	// Reject data of the wrong size or with unknown block ids instead of
	// filling the world with null blocks that crash later.
	if ( typeof( str ) != "string" || str.length != this.sx * this.sy * this.sz )
		throw new Error( "World data has the wrong size." );

	var i = 0;
	
	for ( var x = 0; x < this.sx; x++ ) {
		for ( var y = 0; y < this.sy; y++ ) {
			for ( var z = 0; z < this.sz; z++ ) {
				var block = BLOCK.fromId( str.charCodeAt( i ) - 97 );
				if ( block == null ) throw new Error( "Unknown block id at index " + i + "." );
				this.blocks[x][y][z] = block;
				i = i + 1;
			}
		}
	}
}

// inBounds( x, y, z )
//
// Returns true if the coordinates are whole numbers inside the world.

World.prototype.inBounds = function( x, y, z )
{
	return Math.floor( x ) === x && Math.floor( y ) === y && Math.floor( z ) === z &&
		x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
}

// getBlock( x, y, z )
//
// Get the type of the block at the specified position.
// Mostly for neatness, since accessing the array
// directly is easier and faster.

World.prototype.getBlock = function( x, y, z )
{
	if ( x < 0 || y < 0 || z < 0 || x > this.sx - 1 || y > this.sy - 1 || z > this.sz - 1 ) return BLOCK.AIR;
	return this.blocks[x][y][z];
}

// setBlock( x, y, z )

//
// Out-of-range or non-integer coordinates are ignored. There used to be no
// check here (unlike getBlock), so placing a block at the world edge threw
// or wrote past the end of the array.

World.prototype.setBlock = function( x, y, z, type )
{
	if ( !this.inBounds( x, y, z ) ) return false;
	this.blocks[x][y][z] = type;
	if ( this.renderer != null ) this.renderer.onBlockChanged( x, y, z );
}

// toNetworkString()
//
// Returns a string representation of this world.

World.prototype.toNetworkString = function()
{
	var blockArray = [];
	
	for ( var x = 0; x < this.sx; x++ )
		for ( var y = 0; y < this.sy; y++ )
			for ( var z = 0; z < this.sz; z++ )
				blockArray.push( String.fromCharCode( 97 + this.blocks[x][y][z].id ) );
	
	return blockArray.join( "" );
}

// Export to node.js
if ( typeof( exports ) != "undefined" )
{
	// loadFromFile( filename )
	//
	// Load a world from a file previously saved with saveToFile().
	// The world must have already been allocated with the
	// appropriate dimensions.
	
	// Returns true if loaded, false if no save file exists.
	// Throws if a save file exists but can't be read. It used to return
	// false for any error, and server.js then created a fresh world and
	// saved it over the damaged file, wiping the player's world.
	
	World.prototype.loadFromFile = function( filename )
	{
		var fs = require( "fs" );
		if ( !fs.existsSync( filename ) ) return false;
		
		var data = fs.readFileSync( filename, "utf8" ).split( "," );
		if ( data.length != 4 ) throw new Error( "Save file " + filename + " is damaged." );
		
		this.createFromString( data[3] );
		
		// parseFloat keeps the .5 of a centred spawn point; parseInt dropped it
		this.spawnPoint = new Vector( parseFloat( data[0] ), parseFloat( data[1] ), parseFloat( data[2] ) );
		if ( !isFinite( this.spawnPoint.x ) || !isFinite( this.spawnPoint.y ) || !isFinite( this.spawnPoint.z ) )
			throw new Error( "Save file " + filename + " has an invalid spawn point." );
		return true;
	}
	
	// saveToFile( filename )
	//
	// Saves a world and the spawn point to a file.
	// The world can be loaded from it afterwards with loadFromFile().
	
	World.prototype.saveToFile = function( filename )
	{
		// Write to a temporary file, then rename it over the old save.
		// The rename is atomic, so a crash mid-save leaves the old save intact
		// instead of a half-written file.
		var fs = require( "fs" );
		var data = this.spawnPoint.x + "," + this.spawnPoint.y + "," + this.spawnPoint.z + "," + this.toNetworkString();
		var tmp = filename + ".tmp";
		fs.writeFileSync( tmp, data );
		fs.renameSync( tmp, filename );
	}
	
	exports.World = World;
}