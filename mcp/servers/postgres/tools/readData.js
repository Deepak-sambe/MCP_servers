// mcp/servers/postgres/tools/readData.js
// Tool: Read data from a table (safer alternative to raw queries)

const connection = require('../connection');

/**
 * Read data from a table with optional filtering
 * @param {string} tableName - Table name (with or without schema)
 * @param {Object} options - Query options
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
    const { query, params } = buildSelectQuery(schema, table, options);
    console.log(`   📝 Generated query: ${query.substring(0, 150)}...`);

    // Execute query
    const result = await connection.query(query, params);

    const duration = Date.now() - startTime;
    console.log(`✅ read_data completed in ${duration}ms`);
    console.log(`   📊 Returned ${result.rows.length} rows`);

    return {
      success: true,
      rowCount: result.rows.length,
      rows: result.rows,
      columns: result.fields ? result.fields.map(f => f.name) : [],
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
    SELECT n.nspname as schema_name
    FROM pg_class c
    JOIN pg_namespace n ON c.relnamespace = n.oid
    WHERE c.relname = $1
      AND c.relkind = 'r'
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    ORDER BY CASE n.nspname WHEN 'public' THEN 1 ELSE 2 END
    LIMIT 1
  `;

  try {
    const result = await connection.query(detectQuery, [tableName]);
    const schema = result.rows.length > 0 
      ? result.rows[0].schema_name 
      : 'public';
    return { schema, table: tableName };
  } catch (error) {
    console.warn(`   ⚠️  Schema detection failed, using 'public'`);
    return { schema: 'public', table: tableName };
  }
}

/**
 * Build SELECT query from options
 */
function buildSelectQuery(schema, table, options) {
  const params = [];
  let paramIndex = 1;

  // SELECT clause
  const columns = options.columns && options.columns.length > 0
    ? options.columns.map(col => `"${col}"`).join(', ')
    : '*';

  let query = `SELECT ${columns} FROM "${schema}"."${table}"`;

  // WHERE clause
  if (options.where) {
    // Convert WHERE parameters to PostgreSQL format ($1, $2, etc.)
    let whereClause = options.where;
    if (options.whereParams) {
      for (const [key, value] of Object.entries(options.whereParams)) {
        whereClause = whereClause.replace(new RegExp(`@${key}`, 'g'), `$${paramIndex}`);
        params.push(value);
        paramIndex++;
      }
    }
    query += ` WHERE ${whereClause}`;
  }

  // ORDER BY clause
  if (options.orderBy) {
    query += ` ORDER BY ${options.orderBy}`;
  }

  // LIMIT and OFFSET
  const limit = Math.min(options.limit || 100, 10000);
  const offset = options.offset || 0;

  if (offset > 0) {
    query += ` OFFSET ${offset}`;
  }
  query += ` LIMIT ${limit}`;

  return { query, params };
}

module.exports = readData;