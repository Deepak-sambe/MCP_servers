// mcp/servers/postgres/connection.js
// Manages PostgreSQL database connections

const { Pool } = require('pg');

/**
 * PostgreSQLConnection - Handles database connection lifecycle
 * Singleton pattern - one connection pool for entire application
 */
class PostgreSQLConnection {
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
      console.log('ℹ️  PostgreSQL already connected');
      return this.pool;
    }

    console.log('🔌 Connecting to PostgreSQL...');
    console.log(`📍 Host: ${config.host}`);
    console.log(`📊 Database: ${config.database}`);

    try {
      // Prepare connection configuration
      this.config = {
        host: config.server || config.host,
        port: config.port || 5432,
        database: config.database,
        user: config.user,
        password: config.password,
        ssl: config.ssl !== false ? { rejectUnauthorized: false } : false,
        // Connection pool settings
        max: 10,                          // Maximum 10 connections in pool
        min: 0,                           // Minimum 0 idle connections
        idleTimeoutMillis: 30000,         // Close idle connections after 30s
        connectionTimeoutMillis: 30000,   // Connection timeout: 30 seconds
        ...config.poolConfig
      };

      // Create connection pool
      this.pool = new Pool(this.config);
      
      // Test connection
      const testClient = await this.pool.connect();
      await testClient.query('SELECT 1');
      testClient.release();

      this.isConnected = true;
      console.log('✅ PostgreSQL connected successfully');

      // Handle pool errors
      this.pool.on('error', (err) => {
        console.error('❌ PostgreSQL Pool Error:', err.message);
        this.isConnected = false;
      });

      return this.pool;

    } catch (error) {
      console.error('❌ PostgreSQL Connection Error:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  /**
   * Connect using a connection string
   * @param {string} connectionString - PostgreSQL connection string
   */
  async connectWithConnectionString(connectionString) {
    if (this.isConnected && this.pool) {
      console.log('ℹ️  PostgreSQL already connected');
      return this.pool;
    }

    console.log('🔌 Connecting to PostgreSQL with connection string...');

    try {
      this.pool = new Pool({
        connectionString: connectionString,
        ssl: { rejectUnauthorized: false },
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 30000
      });

      // Test connection
      const testClient = await this.pool.connect();
      await testClient.query('SELECT 1');
      testClient.release();

      this.isConnected = true;
      console.log('✅ PostgreSQL connected successfully');

      this.pool.on('error', (err) => {
        console.error('❌ PostgreSQL Pool Error:', err.message);
        this.isConnected = false;
      });

      return this.pool;

    } catch (error) {
      console.error('❌ PostgreSQL Connection Error:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  /**
   * Execute a SQL query
   * @param {string} query - SQL query to execute
   * @param {Array} params - Query parameters (for parameterized queries)
   * @returns {Promise<Object>} Query result
   */
  async query(query, params = []) {
    if (!this.isConnected || !this.pool) {
      throw new Error('Not connected to database. Call connect() first.');
    }

    try {
      // PostgreSQL uses $1, $2, etc. for parameters
      const result = await this.pool.query(query, params);
      return result;

    } catch (error) {
      console.error('❌ Query Error:', error.message);
      throw error;
    }
  }

  /**
   * Execute a query with a transaction
   * @param {Function} callback - Async function that performs queries
   * @returns {Promise<any>} Result from callback
   */
  async transaction(callback) {
    if (!this.isConnected || !this.pool) {
      throw new Error('Not connected to database. Call connect() first.');
    }

    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Test if connection is working
   * @returns {Promise<boolean>}
   */
  async testConnection() {
    try {
      await this.query('SELECT 1');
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
      console.log('🔌 Disconnecting from PostgreSQL...');
      try {
        await this.pool.end();
        this.isConnected = false;
        this.pool = null;
        console.log('✅ PostgreSQL disconnected');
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

  /**
   * Get pool statistics
   * @returns {Object} Pool stats
   */
  getPoolStats() {
    if (!this.pool) {
      return null;
    }

    return {
      total: this.pool.totalCount,
      idle: this.pool.idleCount,
      waiting: this.pool.waitingCount
    };
  }
}

// Create and export a single instance (singleton pattern)
const connectionInstance = new PostgreSQLConnection();

module.exports = connectionInstance;