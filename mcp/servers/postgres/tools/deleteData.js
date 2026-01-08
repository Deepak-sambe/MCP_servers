// mcp/servers/postgres/tools/deleteData.js
// Tool: Delete data from a table with safety checks

const connection = require('../connection');

/**
 * Delete data from a table
 * @param {string} tableName - Table name (with or without schema)
 * @param {string} whereClause - WHERE condition (without WHERE keyword)
 * @param {Object} whereParams - Parameters for WHERE clause
 * @param {string} schemaName - Optional explicit schema
 * @returns {Promise<Object>} Delete result
 */
async function deleteData(tableName, whereClause, whereParams = {}, schemaName = null) {
  const startTime = Date.now();
  console.log(`🗑️ Tool: delete_data("${tableName}") - Starting...`);

  try {
    // Validate input - WHERE clause is MANDATORY for safety
    if (!whereClause || typeof whereClause !== 'string' || whereClause.trim().length === 0) {
      throw new Error('WHERE clause is required for safety. To delete all rows, use TRUNCATE or pass "1=1"');
    }

    // Warn if deleting all rows
    if (whereClause.trim() === '1=1' || whereClause.trim().toUpperCase() === 'TRUE') {
      console.warn(`   ⚠️  WARNING: Deleting ALL rows from table!`);
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);
    console.log(`   📝 WHERE clause: ${whereClause}`);

    // Convert WHERE clause parameters to PostgreSQL format ($1, $2, etc.)
    let finalWhereClause = whereClause;
    const params = [];
    let paramIndex = 1;
    
    for (const [key, value] of Object.entries(whereParams)) {
      finalWhereClause = finalWhereClause.replace(new RegExp(`@${key}`, 'g'), `$${paramIndex}`);
      params.push(value);
      paramIndex++;
    }

    const query = `
      DELETE FROM "${schema}"."${table}"
      WHERE ${finalWhereClause}
    `;

    console.log(`   📝 Executing delete query...`);

    // Execute delete
    const result = await connection.query(query, params);
    const rowsAffected = result.rowCount;

    const duration = Date.now() - startTime;
    console.log(`✅ delete_data completed in ${duration}ms`);
    console.log(`   📊 Deleted ${rowsAffected} row(s)`);

    if (rowsAffected === 0) {
      console.warn(`   ⚠️  No rows matched the WHERE clause - nothing deleted`);
    }

    return {
      success: true,
      rowsDeleted: rowsAffected,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ delete_data failed after ${duration}ms`);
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
 * Resolve schema and table name from input
 */
async function resolveSchemaAndTable(tableName, schemaName) {
  console.log(`   🔍 Resolving schema for table: "${tableName}", explicit schema: "${schemaName}"`);

  if (schemaName) {
    const table = tableName.includes('.') ? tableName.split('.')[1] : tableName;
    console.log(`   ✓ Using explicit schema: ${schemaName}.${table}`);
    return { schema: schemaName, table };
  }

  if (tableName.includes('.')) {
    const parts = tableName.split('.');
    if (parts.length === 2) {
      console.log(`   ✓ Using schema from table name: ${parts[0]}.${parts[1]}`);
      return { schema: parts[0], table: parts[1] };
    } else {
      throw new Error(`Invalid table name format: "${tableName}"`);
    }
  }

  console.log(`   🔍 Auto-detecting schema for table: "${tableName}"`);
  const detectedSchema = await detectTableSchema(tableName);
  console.log(`   ✓ Auto-detected schema: ${detectedSchema}.${tableName}`);
  
  return { schema: detectedSchema, table: tableName };
}

/**
 * Detect which schema a table belongs to
 */
async function detectTableSchema(tableName) {
  const query = `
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
    const result = await connection.query(query, [tableName]);
    
    if (result.rows.length === 0) {
      console.warn(`   ⚠️  Table "${tableName}" not found, defaulting to 'public'`);
      return 'public';
    }

    return result.rows[0].schema_name;

  } catch (error) {
    console.error(`   ❌ Schema detection failed: ${error.message}`);
    return 'public';
  }
}

module.exports = deleteData;