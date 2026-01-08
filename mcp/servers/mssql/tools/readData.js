// mcp/servers/mssql/tools/readData.js
// Tool: Read data from a table (safer alternative to raw queries)

const connection = require('../connection');

/**
 * Read data from a table with optional filtering
 * @param {string} tableName - Table name (with or without schema)
 * @param {Object} options - Query options
 * @param {string} options.schemaName - Optional explicit schema
 * @param {Array<string>} options.columns - Columns to select (default: all)
 * @param {string} options.where - WHERE clause (without WHERE keyword)
 * @param {Object} options.whereParams - Parameters for WHERE clause
 * @param {string} options.orderBy - ORDER BY clause (without ORDER BY keyword)
 * @param {number} options.limit - Row limit (default: 100, max: 10000)
 * @param {number} options.offset - Number of rows to skip
 * @returns {Promise<Object>} Query results
 */
async function readData(tableName, options = {}) {
  const startTime = Date.now();
  console.log(`🔍 Tool: read_data("${tableName}") - Starting...`);

  try {
    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(
      tableName, 
      options.schemaName
    );
    console.log(`   📊 Reading from: ${schema}.${table}`);

    // Build query
    const query = buildSelectQuery(schema, table, options);
    console.log(`   📝 Generated query: ${query.substring(0, 150)}...`);

    // Execute query
    const result = await connection.query(query, options.whereParams || {});

    const duration = Date.now() - startTime;
    console.log(`✅ read_data completed in ${duration}ms`);
    console.log(`   📊 Returned ${result.recordset.length} rows`);

    return {
      success: true,
      rowCount: result.recordset.length,
      rows: result.recordset,
      columns: Object.keys(result.recordset[0] || {}),
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ read_data failed after ${duration}ms`);
    console.error(`   Error: ${error.message}`);
    console.error(`   Stack: ${error.stack}`);
    
    return {
      success: false,
      error: error.message,
      errorCode: error.code,
      executionTimeMs: duration
    };
  }
}

/**
 * Resolve schema and table name
 */
async function resolveSchemaAndTable(tableName, schemaName) {
  if (schemaName) {
    return {
      schema: schemaName,
      table: tableName.includes('.') ? tableName.split('.')[1] : tableName
    };
  }

  if (tableName.includes('.')) {
    const [schema, table] = tableName.split('.');
    return { schema, table };
  }

  // Auto-detect schema
  const detectQuery = `
    SELECT TOP 1 s.name as schema_name
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE t.name = @tableName
    ORDER BY CASE s.name WHEN 'dbo' THEN 1 ELSE 2 END
  `;

  try {
    const result = await connection.query(detectQuery, { tableName });
    const schema = result.recordset.length > 0 
      ? result.recordset[0].schema_name 
      : 'dbo';
    return { schema, table: tableName };
  } catch (error) {
    console.warn(`   ⚠️  Schema detection failed, using 'dbo'`);
    return { schema: 'dbo', table: tableName };
  }
}

/**
 * Build SELECT query from options
 */
function buildSelectQuery(schema, table, options) {
  // SELECT clause
  const columns = options.columns && options.columns.length > 0
    ? options.columns.join(', ')
    : '*';

  let query = `SELECT ${columns} FROM ${schema}.${table}`;

  // WHERE clause
  if (options.where) {
    query += ` WHERE ${options.where}`;
  }

  // ORDER BY clause
  if (options.orderBy) {
    query += ` ORDER BY ${options.orderBy}`;
  }

  // OFFSET and FETCH (pagination)
  if (options.offset !== undefined || options.limit !== undefined) {
    const offset = options.offset || 0;
    const limit = Math.min(options.limit || 100, 10000);
    
    // Require ORDER BY for OFFSET/FETCH
    if (!options.orderBy) {
      query += ` ORDER BY (SELECT NULL)`;
    }
    
    query += ` OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
  } else {
    // Simple TOP clause
    const limit = Math.min(options.limit || 100, 10000);
    query = query.replace('SELECT', `SELECT TOP ${limit}`);
  }

  return query;
}

module.exports = readData;