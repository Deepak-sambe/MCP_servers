// mcp/servers/mssql/connection.js
// Manages SQL Server database connections

const sql = require('mssql');

/**
 * MSSQLConnection - Handles database connection lifecycle
 * Singleton pattern - one connection pool for entire application
 */
class MSSQLConnection {
  constructor() {
    this.pool = null;           // Connection pool instance
    this.config = null;         // Connection configuration
    this.isConnected = false;   // Connection status flag
  }

  /**
   * Connect to database using configuration object
   * @param {Object} config - Database configuration
   */
  async connect(config) {
    if (this.isConnected && this.pool) {
      console.log('ℹ️  MSSQL already connected');
      return this.pool;
    }

    console.log('🔌 Connecting to MSSQL...');
    console.log(`📍 Server: ${config.server}`);
    console.log(`📊 Database: ${config.database}`);

    try {
      // Prepare connection configuration
      this.config = {
        server: config.server || config.host,
        port: config.port || 1433,
        database: config.database,
        user: config.user,
        password: config.password,
        options: {
          encrypt: true,                    // Always use encryption
          trustServerCertificate: false,    // Validate SSL certificates
          connectTimeout: 30000,            // Connection timeout: 30 seconds
          requestTimeout: 30000,            // Query timeout: 30 seconds
          ...config.options
        },
        pool: {
          max: 10,                          // Maximum 10 connections in pool
          min: 0,                           // Minimum 0 idle connections
          idleTimeoutMillis: 30000          // Close idle connections after 30s
        }
      };

      // Create connection pool
      this.pool = await sql.connect(this.config);
      this.isConnected = true;

      console.log('✅ MSSQL connected successfully');

      // Handle pool errors
      this.pool.on('error', (err) => {
        console.error('❌ MSSQL Pool Error:', err.message);
        this.isConnected = false;
      });

      return this.pool;

    } catch (error) {
      console.error('❌ MSSQL Connection Error:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  /**
   * Connect using a connection string
   * @param {string} connectionString - Full connection string
   */
  async connectWithConnectionString(connectionString) {
    if (this.isConnected && this.pool) {
      console.log('ℹ️  MSSQL already connected');
      return this.pool;
    }

    console.log('🔌 Connecting to MSSQL with connection string...');

    try {
      this.pool = await sql.connect(connectionString);
      this.isConnected = true;

      console.log('✅ MSSQL connected successfully');

      this.pool.on('error', (err) => {
        console.error('❌ MSSQL Pool Error:', err.message);
        this.isConnected = false;
      });

      return this.pool;

    } catch (error) {
      console.error('❌ MSSQL Connection Error:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  /**
   * Execute a SQL query
   * @param {string} query - SQL query to execute
   * @param {Object} params - Query parameters (for parameterized queries)
   * @returns {Promise<Object>} Query result
   */
  async query(query, params = {}) {
    if (!this.isConnected || !this.pool) {
      throw new Error('Not connected to database. Call connect() first.');
    }

    try {
      const request = this.pool.request();

      // Add parameters to prevent SQL injection
      for (const [key, value] of Object.entries(params)) {
        request.input(key, value);
      }

      // Execute query
      const result = await request.query(query);

      return result;

    } catch (error) {
      console.error('❌ Query Error:', error.message);
      throw error;
    }
  }

  /**
   * Test if connection is working
   * @returns {Promise<boolean>}
   */
  async testConnection() {
    try {
      await this.query('SELECT 1 AS test');
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Disconnect from database
   */
  async disconnect() {
    if (this.pool) {
      console.log('🔌 Disconnecting from MSSQL...');
      try {
        await this.pool.close();
        this.isConnected = false;
        this.pool = null;
        console.log('✅ MSSQL disconnected');
      } catch (error) {
        console.error('❌ Disconnect Error:', error.message);
      }
    }
  }

  /**
   * Check if connected
   * @returns {boolean}
   */
  isConnectedToDatabase() {
    return this.isConnected && this.pool !== null;
  }
}

// Export a single instance (singleton pattern)
module.exports = new MSSQLConnection();