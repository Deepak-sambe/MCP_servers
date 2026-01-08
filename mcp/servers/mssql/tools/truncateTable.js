// mcp/servers/mssql/tools/truncateTable.js
// Tool: Truncate a table (remove all rows but keep structure)

const connection = require('../connection');

/**
 * Truncate a table (removes all rows, keeps structure)
 * FASTER than DELETE but cannot be rolled back
 * @param {string} tableName - Table name (with or without schema)
 * @param {string} schemaName - Optional explicit schema
 * @param {boolean} confirmTruncate - Safety confirmation (must be true)
 * @returns {Promise<Object>} Truncate result
 */
async function truncateTable(tableName, schemaName = null, confirmTruncate = false) {
  const startTime = Date.now();
  console.log(`✂️ Tool: truncate_table("${tableName}") - Starting...`);
  console.warn(`   ⚠️  WARNING: TRUNCATE removes all rows and cannot be rolled back!`);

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
      throw new Error(
        `Cannot truncate table "${schema}.${table}" because it is referenced by foreign key constraints in: ` +
        hasForeignKeys.referencingTables.join(', ') + 
        '. Either drop the foreign keys first or use DELETE instead of TRUNCATE.'
      );
    }

    // Build and execute TRUNCATE TABLE
    const query = `TRUNCATE TABLE ${schema}.${table}`;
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
    
    // Provide helpful error message if it's a foreign key issue
    if (error.message.includes('TRUNCATE') && error.message.includes('REFERENCE')) {
      console.error(`   💡 Tip: Use delete_data tool instead, or remove foreign key constraints first`);
    }
    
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
 * Get table row count
 */
async function getTableRowCount(schema, table) {
  const query = `
    SELECT ISNULL(SUM(p.rows), 0) as row_count
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    INNER JOIN sys.partitions p ON t.object_id = p.object_id
    WHERE s.name = @schema 
      AND t.name = @table
      AND p.index_id IN (0, 1)
  `;

  try {
    const result = await connection.query(query, { schema, table });
    return result.recordset[0]?.row_count || 0;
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
      OBJECT_SCHEMA_NAME(fk.parent_object_id) + '.' + OBJECT_NAME(fk.parent_object_id) as referencing_table,
      fk.name as constraint_name
    FROM sys.foreign_keys fk
    INNER JOIN sys.tables t ON fk.referenced_object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema AND t.name = @table
  `;

  try {
    const result = await connection.query(query, { schema, table });
    
    if (result.recordset.length > 0) {
      return {
        isReferenced: true,
        referencingTables: result.recordset.map(row => row.referencing_table)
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

module.exports = truncateTable;