// mcp/servers/postgres/tools/updateData.js
// Tool: Update data in a table with full schema handling

const connection = require('../connection');

/**
 * Update data in a table
 * @param {string} tableName - Table name (with or without schema)
 * @param {Object} data - Data to update (column-value pairs)
 * @param {string} whereClause - WHERE condition (without WHERE keyword)
 * @param {Object} whereParams - Parameters for WHERE clause
 * @param {string} schemaName - Optional explicit schema
 * @returns {Promise<Object>} Update result
 */
async function updateData(tableName, data, whereClause, whereParams = {}, schemaName = null) {
  const startTime = Date.now();
  console.log(`✏️ Tool: update_data("${tableName}") - Starting...`);

  try {
    // Validate input
    if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
      throw new Error('Data parameter is required and must be a non-empty object');
    }

    if (!whereClause || typeof whereClause !== 'string' || whereClause.trim().length === 0) {
      throw new Error('WHERE clause is required for safety. To update all rows, use "1=1"');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);
    console.log(`   📝 WHERE clause: ${whereClause}`);

    // Build SET clause with parameterized values (PostgreSQL: $1, $2, etc.)
    const columns = Object.keys(data);
    console.log(`   📝 Updating columns: ${columns.join(', ')}`);

    const setClauses = columns.map((col, idx) => `"${col}" = $${idx + 1}`);
    const params = columns.map(col => data[col]);
    
    // Convert WHERE clause parameters
    let finalWhereClause = whereClause;
    let paramIndex = params.length + 1;
    
    for (const [key, value] of Object.entries(whereParams)) {
      finalWhereClause = finalWhereClause.replace(new RegExp(`@${key}`, 'g'), `$${paramIndex}`);
      params.push(value);
      paramIndex++;
    }

    const query = `
      UPDATE "${schema}"."${table}"
      SET ${setClauses.join(', ')}
      WHERE ${finalWhereClause}
    `;

    console.log(`   📝 Executing update query...`);

    // Execute update
    const result = await connection.query(query, params);
    const rowsAffected = result.rowCount;

    const duration = Date.now() - startTime;
    console.log(`✅ update_data completed in ${duration}ms`);
    console.log(`   📊 Updated ${rowsAffected} row(s)`);

    if (rowsAffected === 0) {
      console.warn(`   ⚠️  No rows matched the WHERE clause`);
    }

    return {
      success: true,
      rowsAffected: rowsAffected,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ update_data failed after ${duration}ms`);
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

module.exports = updateData;