// mcp/servers/postgres/tools/truncateTable.js
// Tool: Truncate a table (remove all rows but keep structure)

const connection = require('../connection');

/**
 * Truncate a table (removes all rows, keeps structure)
 * FASTER than DELETE but cannot be rolled back (unless in transaction)
 * @param {string} tableName - Table name (with or without schema)
 * @param {string} schemaName - Optional explicit schema
 * @param {boolean} confirmTruncate - Safety confirmation (must be true)
 * @returns {Promise<Object>} Truncate result
 */
async function truncateTable(tableName, schemaName = null, confirmTruncate = false) {
  const startTime = Date.now();
  console.log(`✂️ Tool: truncate_table("${tableName}") - Starting...`);
  console.warn(`   ⚠️  WARNING: TRUNCATE removes all rows!`);

  try {
    // SAFETY CHECK 1: Require explicit confirmation
    if (confirmTruncate !== true) {
      throw new Error('TRUNCATE TABLE requires explicit confirmation. Set confirmTruncate=true to proceed.');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);

    // SAFETY CHECK 2: Verify table exists
    const exists = await checkTableExists(schema, table);
    if (!exists) {
      throw new Error(`Table "${schema}.${table}" does not exist`);
    }

    // Get row count before truncating
    const rowCountBefore = await getTableRowCount(schema, table);
    console.warn(`   ⚠️  About to delete ${rowCountBefore.toLocaleString()} rows`);

    // SAFETY CHECK 3: Check for foreign key constraints
    const hasForeignKeys = await checkForeignKeyConstraints(schema, table);
    if (hasForeignKeys.isReferenced) {
      console.warn(`   ⚠️  Table is referenced by: ${hasForeignKeys.referencingTables.join(', ')}`);
      console.warn(`   ℹ️  Using CASCADE to handle dependencies`);
    }

    // Build and execute TRUNCATE TABLE
    // PostgreSQL CASCADE will also truncate dependent tables
    const query = `TRUNCATE TABLE "${schema}"."${table}" ${hasForeignKeys.isReferenced ? 'CASCADE' : ''}`;
    console.log(`   📝 Executing: ${query}`);

    await connection.query(query);

    const duration = Date.now() - startTime;
    console.log(`✅ truncate_table completed in ${duration}ms`);
    console.log(`   📊 All ${rowCountBefore.toLocaleString()} rows deleted`);
    console.log(`   ℹ️  Table structure preserved (columns, indexes, constraints)`);

    return {
      success: true,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`,
        rowsDeleted: rowCountBefore
      },
      executionTimeMs: duration,
      note: 'Table structure preserved. Only data was deleted.'
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ truncate_table failed after ${duration}ms`);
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
 * Check if table exists
 */
async function checkTableExists(schema, table) {
  const query = `
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON c.relnamespace = n.oid
    WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r'
  `;

  try {
    const result = await connection.query(query, [schema, table]);
    return result.rows.length > 0;
  } catch (error) {
    console.error(`   ❌ Error checking table existence: ${error.message}`);
    return false;
  }
}

/**
 * Get table row count
 */
async function getTableRowCount(schema, table) {
  const query = `SELECT count(*) as count FROM "${schema}"."${table}"`;

  try {
    const result = await connection.query(query);
    return parseInt(result.rows[0].count);
  } catch (error) {
    console.error(`   ❌ Error getting row count: ${error.message}`);
    return 0;
  }
}

/**
 * Check if table has foreign key constraints that prevent TRUNCATE
 */
async function checkForeignKeyConstraints(schema, table) {
  // Check if OTHER tables reference THIS table
  const query = `
    SELECT 
      n1.nspname || '.' || cl1.relname as referencing_table,
      con.conname as constraint_name
    FROM pg_constraint con
    JOIN pg_class cl1 ON con.conrelid = cl1.oid
    JOIN pg_namespace n1 ON cl1.relnamespace = n1.oid
    JOIN pg_class cl2 ON con.confrelid = cl2.oid
    JOIN pg_namespace n2 ON cl2.relnamespace = n2.oid
    WHERE n2.nspname = $1 AND cl2.relname = $2 AND con.contype = 'f'
  `;

  try {
    const result = await connection.query(query, [schema, table]);
    
    if (result.rows.length > 0) {
      return {
        isReferenced: true,
        referencingTables: result.rows.map(row => row.referencing_table)
      };
    }

    return { isReferenced: false, referencingTables: [] };

  } catch (error) {
    console.error(`   ❌ Error checking foreign keys: ${error.message}`);
    return { isReferenced: false, referencingTables: [] };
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
      throw new Error(`Table "${tableName}" not found in any schema`);
    }

    return result.rows[0].schema_name;

  } catch (error) {
    throw new Error(`Failed to detect schema: ${error.message}`);
  }
}

module.exports = truncateTable;