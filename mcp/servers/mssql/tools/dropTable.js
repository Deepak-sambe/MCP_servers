// mcp/servers/mssql/tools/dropTable.js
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
    console.warn(`      - Created: ${metadata.createdDate}`);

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
    const query = `DROP TABLE ${schema}.${table}`;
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
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema AND t.name = @table
  `;

  try {
    const result = await connection.query(query, { schema, table });
    return result.recordset.length > 0;
  } catch (error) {
    console.error(`   ❌ Error checking table existence: ${error.message}`);
    return false;
  }
}

/**
 * Get comprehensive table metadata
 */
async function getTableMetadata(schema, table) {
  // Get row count
  const rowCountQuery = `
    SELECT ISNULL(SUM(p.rows), 0) as row_count
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    INNER JOIN sys.partitions p ON t.object_id = p.object_id
    WHERE s.name = @schema 
      AND t.name = @table
      AND p.index_id IN (0, 1)
  `;

  // Get column count
  const columnCountQuery = `
    SELECT COUNT(*) as column_count
    FROM sys.columns c
    INNER JOIN sys.tables t ON c.object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema AND t.name = @table
  `;

  // Get index count
  const indexCountQuery = `
    SELECT COUNT(*) as index_count
    FROM sys.indexes i
    INNER JOIN sys.tables t ON i.object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema 
      AND t.name = @table
      AND i.type > 0
  `;

  // Get foreign key count
  const fkCountQuery = `
    SELECT COUNT(*) as fk_count
    FROM sys.foreign_keys fk
    INNER JOIN sys.tables t ON fk.parent_object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema AND t.name = @table
  `;

  // Get created date
  const createdDateQuery = `
    SELECT t.create_date
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema AND t.name = @table
  `;

  try {
    const params = { schema, table };
    
    const rowCountResult = await connection.query(rowCountQuery, params);
    const columnCountResult = await connection.query(columnCountQuery, params);
    const indexCountResult = await connection.query(indexCountQuery, params);
    const fkCountResult = await connection.query(fkCountQuery, params);
    const createdDateResult = await connection.query(createdDateQuery, params);

    return {
      rowCount: rowCountResult.recordset[0]?.row_count || 0,
      columnCount: columnCountResult.recordset[0]?.column_count || 0,
      indexCount: indexCountResult.recordset[0]?.index_count || 0,
      foreignKeyCount: fkCountResult.recordset[0]?.fk_count || 0,
      createdDate: createdDateResult.recordset[0]?.create_date || null
    };

  } catch (error) {
    console.error(`   ❌ Error getting table metadata: ${error.message}`);
    return {
      rowCount: 0,
      columnCount: 0,
      indexCount: 0,
      foreignKeyCount: 0,
      createdDate: null
    };
  }
}

/**
 * Get tables that depend on this table (foreign key references TO this table)
 */
async function getTableDependencies(schema, table) {
  const query = `
    SELECT 
      OBJECT_SCHEMA_NAME(fk.parent_object_id) + '.' + OBJECT_NAME(fk.parent_object_id) as from_table,
      fk.name as constraint_name
    FROM sys.foreign_keys fk
    INNER JOIN sys.tables t ON fk.referenced_object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema AND t.name = @table
  `;

  try {
    const result = await connection.query(query, { schema, table });
    return result.recordset.map(row => ({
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
    SELECT s.name as schema_name
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE t.name = @tableName
    ORDER BY CASE s.name WHEN 'dbo' THEN 1 ELSE 2 END
  `;

  try {
    const result = await connection.query(query, { tableName });
    
    if (result.recordset.length === 0) {
      throw new Error(`Table "${tableName}" not found in any schema`);
    }

    return result.recordset[0].schema_name;

  } catch (error) {
    throw new Error(`Failed to detect schema: ${error.message}`);
  }
}

module.exports = dropTable;