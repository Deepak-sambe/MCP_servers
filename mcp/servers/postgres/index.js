// mcp/servers/postgres/index.js
// PostgreSQL MCP Server - Main server class that manages all tools

const connection = require('./connection');

// Import all tools
const listSchemas = require('./tools/listSchemas');
const listTables = require('./tools/listTables');
const describeTable = require('./tools/describeTable');
const executeQuery = require('./tools/executeQuery');
const readData = require('./tools/readData');
const insertData = require('./tools/insertData');
const updateData = require('./tools/updateData');
const deleteData = require('./tools/deleteData');
const createTable = require('./tools/createTable');
const dropTable = require('./tools/dropTable');
const truncateTable = require('./tools/truncateTable');
const createIndex = require('./tools/createIndex');
const dropIndex = require('./tools/dropIndex');

/**
 * PostgreSQL MCP Server
 * Provides database tools for PostgreSQL / Azure Database for PostgreSQL
 */
class PostgreSQLServer {
  constructor() {
    this.name = 'postgres';
    this.version = '1.0.0';
    this.isInitialized = false;
    this.config = null;
  }

  /**
   * Initialize the MCP server with database connection
   * @param {Object} config - Database configuration
   * @param {string} config.host - Database host
   * @param {string} config.database - Database name
   * @param {string} config.user - Username
   * @param {string} config.password - Password
   * @param {string} config.connectionString - Or use connection string
   */
  async initialize(config) {
    console.log('🔧 Initializing PostgreSQL MCP Server...');
    console.log(`   Server: ${this.name}`);
    console.log(`   Version: ${this.version}`);

    try {
      this.config = config;

      // Connect to database
      if (config.connectionString) {
        await connection.connectWithConnectionString(config.connectionString);
      } else {
        await connection.connect(config);
      }

      // Test connection
      const isConnected = await connection.testConnection();
      if (!isConnected) {
        throw new Error('Connection test failed');
      }

      this.isInitialized = true;
      console.log('✅ PostgreSQL MCP Server initialized successfully');

      return {
        success: true,
        server: this.name,
        version: this.version,
        toolCount: this.getToolDefinitions().length
      };

    } catch (error) {
      console.error('❌ PostgreSQL MCP Server initialization failed');
      console.error(`   Error: ${error.message}`);
      this.isInitialized = false;
      throw error;
    }
  }

  /**
   * Get all available tool definitions
   * @returns {Array} Tool definitions in MCP format
   */
  getToolDefinitions() {
    return [
      // Tool 1: List Schemas
      {
        name: 'postgres_list_schemas',
        description: 'List all schemas in the database with metadata',
        inputSchema: {
          type: 'object',
          properties: {},
          required: []
        }
      },

      // Tool 2: List Tables
      {
        name: 'postgres_list_tables',
        description: 'List all tables in the database, optionally filtered by schema',
        inputSchema: {
          type: 'object',
          properties: {
            schemaFilter: {
              type: 'string',
              description: 'Optional: Filter tables by schema name'
            },
            includeRowCount: {
              type: 'boolean',
              description: 'Optional: Include row counts (may be slower)',
              default: false
            }
          },
          required: []
        }
      },

      // Tool 3: Describe Table
      {
        name: 'postgres_describe_table',
        description: 'Get comprehensive schema information about a table including columns, indexes, and foreign keys',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name (can include schema like "schema.table" or just "table")'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name (overrides schema in tableName)'
            }
          },
          required: ['tableName']
        }
      },

      // Tool 4: Execute Query
      {
        name: 'postgres_execute_query',
        description: 'Execute a SELECT query (read-only, no modifications allowed)',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'SELECT query to execute'
            },
            limit: {
              type: 'number',
              description: 'Maximum rows to return (default: 100, max: 10000)',
              default: 100
            },
            params: {
              type: 'array',
              description: 'Optional: Parameterized query parameters ($1, $2, etc.)',
              items: {}
            }
          },
          required: ['query']
        }
      },

      // Tool 5: Read Data
      {
        name: 'postgres_read_data',
        description: 'Read data from a table with optional filtering, sorting, and pagination',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name to read from'
            },
            options: {
              type: 'object',
              description: 'Query options',
              properties: {
                schemaName: { type: 'string', description: 'Explicit schema name' },
                columns: { type: 'array', items: { type: 'string' }, description: 'Columns to select' },
                where: { type: 'string', description: 'WHERE clause (without WHERE keyword)' },
                whereParams: { type: 'object', description: 'Parameters for WHERE clause (@key format)' },
                orderBy: { type: 'string', description: 'ORDER BY clause (without ORDER BY keyword)' },
                limit: { type: 'number', description: 'Row limit', default: 100 },
                offset: { type: 'number', description: 'Rows to skip' }
              }
            }
          },
          required: ['tableName']
        }
      },

      // Tool 6: Insert Data
      {
        name: 'postgres_insert_data',
        description: 'Insert one or more rows into a table',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name to insert into'
            },
            data: {
              type: ['object', 'array'],
              description: 'Data to insert (single object or array of objects)'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            }
          },
          required: ['tableName', 'data']
        }
      },

      // Tool 7: Update Data
      {
        name: 'postgres_update_data',
        description: 'Update rows in a table (requires WHERE clause for safety)',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name to update'
            },
            data: {
              type: 'object',
              description: 'Data to update (column-value pairs)'
            },
            whereClause: {
              type: 'string',
              description: 'WHERE condition (without WHERE keyword). Required for safety.'
            },
            whereParams: {
              type: 'object',
              description: 'Parameters for WHERE clause (@key format)'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            }
          },
          required: ['tableName', 'data', 'whereClause']
        }
      },

      // Tool 8: Delete Data
      {
        name: 'postgres_delete_data',
        description: 'Delete rows from a table (requires WHERE clause for safety)',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name to delete from'
            },
            whereClause: {
              type: 'string',
              description: 'WHERE condition (without WHERE keyword). Required for safety.'
            },
            whereParams: {
              type: 'object',
              description: 'Parameters for WHERE clause (@key format)'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            }
          },
          required: ['tableName', 'whereClause']
        }
      },

      // Tool 9: Create Table
      {
        name: 'postgres_create_table',
        description: 'Create a new table with specified columns',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Name for the new table'
            },
            columns: {
              type: 'array',
              description: 'Array of column definitions',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'Column name' },
                  type: { type: 'string', description: 'Data type (e.g., INTEGER, VARCHAR, TIMESTAMP)' },
                  length: { type: 'number', description: 'Length for VARCHAR/CHAR types' },
                  precision: { type: 'number', description: 'Precision for DECIMAL/NUMERIC' },
                  scale: { type: 'number', description: 'Scale for DECIMAL/NUMERIC' },
                  nullable: { type: 'boolean', description: 'Allow NULL values' },
                  primaryKey: { type: 'boolean', description: 'Is primary key' },
                  identity: { type: 'boolean', description: 'Is identity column (auto-increment)' },
                  unique: { type: 'boolean', description: 'Unique constraint' },
                  default: { description: 'Default value' }
                },
                required: ['name', 'type']
              }
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Schema for the table (default: public)'
            }
          },
          required: ['tableName', 'columns']
        }
      },

      // Tool 10: Drop Table
      {
        name: 'postgres_drop_table',
        description: 'Drop (delete) a table - DESTRUCTIVE operation, cannot be undone',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name to drop'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            },
            confirmDrop: {
              type: 'boolean',
              description: 'REQUIRED: Must be true to confirm the drop operation',
              default: false
            }
          },
          required: ['tableName', 'confirmDrop']
        }
      },

      // Tool 11: Truncate Table
      {
        name: 'postgres_truncate_table',
        description: 'Remove all rows from a table (faster than DELETE, uses CASCADE for foreign keys)',
        inputSchema: {
          type: 'object',
          properties: {
            tableName: {
              type: 'string',
              description: 'Table name to truncate'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            },
            confirmTruncate: {
              type: 'boolean',
              description: 'REQUIRED: Must be true to confirm the truncate operation',
              default: false
            }
          },
          required: ['tableName', 'confirmTruncate']
        }
      },

      // Tool 12: Create Index
      {
        name: 'postgres_create_index',
        description: 'Create an index on a table to improve query performance',
        inputSchema: {
          type: 'object',
          properties: {
            indexName: {
              type: 'string',
              description: 'Name for the new index'
            },
            tableName: {
              type: 'string',
              description: 'Table to create index on'
            },
            columns: {
              type: ['string', 'array'],
              description: 'Column(s) to index (string or array of strings)'
            },
            options: {
              type: 'object',
              description: 'Index options',
              properties: {
                unique: { type: 'boolean', description: 'Create unique index', default: false },
                method: { type: 'string', description: 'Index method: btree, hash, gist, gin, brin', default: 'btree' },
                where: { type: 'string', description: 'Filter condition for partial index' }
              }
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            }
          },
          required: ['indexName', 'tableName', 'columns']
        }
      },

      // Tool 13: Drop Index
      {
        name: 'postgres_drop_index',
        description: 'Drop an index from a table',
        inputSchema: {
          type: 'object',
          properties: {
            indexName: {
              type: 'string',
              description: 'Name of the index to drop'
            },
            tableName: {
              type: 'string',
              description: 'Optional: Table the index is on (not strictly required in PostgreSQL)'
            },
            schemaName: {
              type: 'string',
              description: 'Optional: Explicit schema name'
            },
            confirmDrop: {
              type: 'boolean',
              description: 'REQUIRED: Must be true to confirm the drop operation',
              default: false
            }
          },
          required: ['indexName', 'confirmDrop']
        }
      }
    ];
  }

  /**
   * Execute a tool by name
   * @param {string} toolName - Name of the tool to execute
   * @param {Object} args - Tool arguments
   * @returns {Promise<Object>} Tool execution result
   */
  async executeTool(toolName, args) {
    if (!this.isInitialized) {
      throw new Error('PostgreSQL MCP Server not initialized. Call initialize() first.');
    }

    console.log(`\n🔧 Executing tool: ${toolName}`);
    console.log(`   Arguments:`, JSON.stringify(args, null, 2));

    try {
      let result;

      switch (toolName) {
        case 'postgres_list_schemas':
          result = await listSchemas();
          break;

        case 'postgres_list_tables':
          result = await listTables(args.schemaFilter, args.includeRowCount);
          break;

        case 'postgres_describe_table':
          result = await describeTable(args.tableName, args.schemaName);
          break;

        case 'postgres_execute_query':
          result = await executeQuery(args.query, args.limit, args.params);
          break;

        case 'postgres_read_data':
          result = await readData(args.tableName, args.options);
          break;

        case 'postgres_insert_data':
          result = await insertData(args.tableName, args.data, args.schemaName);
          break;

        case 'postgres_update_data':
          result = await updateData(
            args.tableName,
            args.data,
            args.whereClause,
            args.whereParams,
            args.schemaName
          );
          break;

        case 'postgres_delete_data':
          result = await deleteData(
            args.tableName,
            args.whereClause,
            args.whereParams,
            args.schemaName
          );
          break;

        case 'postgres_create_table':
          result = await createTable(
            args.tableName,
            args.columns,
            args.schemaName,
            args.options
          );
          break;

        case 'postgres_drop_table':
          result = await dropTable(args.tableName, args.schemaName, args.confirmDrop);
          break;

        case 'postgres_truncate_table':
          result = await truncateTable(args.tableName, args.schemaName, args.confirmTruncate);
          break;

        case 'postgres_create_index':
          result = await createIndex(
            args.indexName,
            args.tableName,
            args.columns,
            args.options,
            args.schemaName
          );
          break;

        case 'postgres_drop_index':
          result = await dropIndex(
            args.indexName,
            args.tableName,
            args.schemaName,
            args.confirmDrop
          );
          break;

        default:
          throw new Error(`Unknown tool: ${toolName}`);
      }

      console.log(`✅ Tool execution completed`);
      return result;

    } catch (error) {
      console.error(`❌ Tool execution failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get server status
   * @returns {Object} Server status information
   */
  getStatus() {
    return {
      name: this.name,
      version: this.version,
      initialized: this.isInitialized,
      connected: connection.isConnectedToDatabase(),
      toolCount: this.getToolDefinitions().length,
      poolStats: connection.getPoolStats()
    };
  }

  /**
   * Shutdown the server and cleanup
   */
  async shutdown() {
    console.log('🛑 Shutting down PostgreSQL MCP Server...');
    
    try {
      await connection.disconnect();
      this.isInitialized = false;
      console.log('✅ PostgreSQL MCP Server shutdown complete');
    } catch (error) {
      console.error('❌ Error during shutdown:', error.message);
    }
  }
}

// Export singleton instance
module.exports = new PostgreSQLServer();