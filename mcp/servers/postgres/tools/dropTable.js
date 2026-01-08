// mcp/servers/postgres/tools/dropTable.js
// Tool: Drop (delete) a table - DANGEROUS operation with safety checks

const connection = require('../connection');

/**
 * Drop (delete) a table
 * WARNING: This is a destructive operation that cannot be undone!
 * @param {string} tableName - Table name (with or without schema)
 * @param {string} schemaName - Optional explicit schema
 * @param {boolean} confirmDrop - Safety confirmation (must be true)
 * @returns {Promise<Object>} Drop result
 */
async function dropTable(tableName, schemaName = null, confirmDrop = false) {
  const startTime = Date.now();
  console.log(`🗑️ Tool: drop_table("${tableName}") - Starting...`);
  console.warn(`   ⚠️  WARNING: This is a DESTRUCTIVE operation!`);

  try {
    // SAFETY CHECK 1: Require explicit confirmation
    if (confirmDrop !== true) {
      throw new Error('DROP TABLE requires explicit confirmation. Set confirmDrop=true to proceed. This operation CANNOT be undone!');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);

    // SAFETY CHECK 2: Verify table exists
    const exists = await checkTableExists(schema, table);
    if (!exists) {
      throw new Error(`Table "${schema}.${table}" does not exist`);
    }

    // Get metadata before dropping (for logging and confirmation)
    const metadata = await getTableMetadata(schema, table);
    console.warn(`   ⚠️  Table details:`);
    console.warn(`      - Rows: ${metadata.rowCount.toLocaleString()}`);
    console.warn(`      - Columns: ${metadata.columnCount}`);
    console.warn(`      - Indexes: ${metadata.indexCount}`);
    console.warn(`      - Foreign Keys: ${metadata.foreignKeyCount}`);

    // SAFETY CHECK 3: Warn about foreign key dependencies
    if (metadata.foreignKeyCount > 0) {
      console.warn(`   ⚠️  WARNING: Table has ${metadata.foreignKeyCount} foreign key constraint(s)!`);
    }

    // Check if other tables reference this table
    const dependencies = await getTableDependencies(schema, table);
    if (dependencies.length > 0) {
      console.warn(`   ⚠️  WARNING: ${dependencies.length} other table(s) reference this table:`);
      dependencies.forEach(dep => {
        console.warn(`      - ${dep.fromTable} → ${dep.constraintName}`);
      });
    }

    // Build and execute DROP TABLE
    const query = `DROP TABLE "${schema}"."${table}" CASCADE`;
    console.log(`   📝 Executing: ${query}`);

    await connection.query(query);

    const duration = Date.now() - startTime;
    console.log(`✅ drop_table completed in ${duration}ms`);
    console.log(`   🗑️  Table "${schema}.${table}" has been PERMANENTLY DELETED`);
    console.log(`   📊 ${metadata.rowCount.toLocaleString()} rows were deleted`);

    return {
      success: true,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`,
        rowsDeleted: metadata.rowCount,
        columnCount: metadata.columnCount,
        hadForeignKeys: metadata.foreignKeyCount > 0,
        hadDependencies: dependencies.length > 0
      },
      executionTimeMs: duration,
      warning: 'Table has been permanently deleted and cannot be recovered'
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ drop_table failed after ${duration}ms`);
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
 * Get comprehensive table metadata
 */
async function getTableMetadata(schema, table) {
  try {
    // Get row count
    const rowCountQuery = `SELECT count(*) as count FROM "${schema}"."${table}"`;
    const rowCountResult = await connection.query(rowCountQuery);

    // Get column count
    const columnCountQuery = `
      SELECT count(*) as count
      FROM pg_attribute a
      JOIN pg_class c ON a.attrelid = c.oid
      JOIN pg_namespace n ON c.relnamespace = n.oid
      WHERE n.nspname = $1 AND c.relname = $2
        AND a.attnum > 0 AND NOT a.attisdropped
    `;
    const columnCountResult = await connection.query(columnCountQuery, [schema, table]);

    // Get index count
    const indexCountQuery = `
      SELECT count(*) as count
      FROM pg_index idx
      JOIN pg_class t ON t.oid = idx.indrelid
      JOIN pg_namespace n ON t.relnamespace = n.oid
      WHERE n.nspname = $1 AND t.relname = $2
    `;
    const indexCountResult = await connection.query(indexCountQuery, [schema, table]);

    // Get foreign key count
    const fkCountQuery = `
      SELECT count(*) as count
      FROM pg_constraint con
      JOIN pg_class cl ON con.conrelid = cl.oid
      JOIN pg_namespace n ON cl.relnamespace = n.oid
      WHERE n.nspname = $1 AND cl.relname = $2 AND con.contype = 'f'
    `;
    const fkCountResult = await connection.query(fkCountQuery, [schema, table]);

    return {
      rowCount: parseInt(rowCountResult.rows[0].count),
      columnCount: parseInt(columnCountResult.rows[0].count),
      indexCount: parseInt(indexCountResult.rows[0].count),
      foreignKeyCount: parseInt(fkCountResult.rows[0].count)
    };

  } catch (error) {
    console.error(`   ❌ Error getting table metadata: ${error.message}`);
    return {
      rowCount: 0,
      columnCount: 0,
      indexCount: 0,
      foreignKeyCount: 0
    };
  }
}

/**
 * Get tables that depend on this table (foreign key references TO this table)
 */
async function getTableDependencies(schema, table) {
  const query = `
    SELECT 
      n1.nspname || '.' || cl1.relname as from_table,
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
    return result.rows.map(row => ({
      fromTable: row.from_table,
      constraintName: row.constraint_name
    }));
  } catch (error) {
    console.error(`   ❌ Error getting dependencies: ${error.message}`);
    return [];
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

module.exports = dropTable;