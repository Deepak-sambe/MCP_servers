// mcp/servers/mssql/tools/dropIndex.js
// Tool: Drop an index from a table with comprehensive checks

const connection = require('../connection');

/**
 * Drop an index from a table
 * @param {string} indexName - Name of the index to drop
 * @param {string} tableName - Table name (with or without schema)
 * @param {string} schemaName - Optional explicit schema
 * @param {boolean} confirmDrop - Safety confirmation (default: false)
 * @returns {Promise<Object>} Drop index result
 */
async function dropIndex(indexName, tableName, schemaName = null, confirmDrop = false) {
  const startTime = Date.now();
  console.log(`🗑️ Tool: drop_index("${indexName}") - Starting...`);

  try {
    // Validate input
    if (!indexName || typeof indexName !== 'string' || indexName.trim().length === 0) {
      throw new Error('Index name is required and must be a non-empty string');
    }

    if (!tableName || typeof tableName !== 'string' || tableName.trim().length === 0) {
      throw new Error('Table name is required and must be a non-empty string');
    }

    // SAFETY CHECK: Require confirmation for drop operations
    if (confirmDrop !== true) {
      console.warn(`   ⚠️  Drop operation requires confirmation`);
      throw new Error('Dropping an index requires confirmation. Set confirmDrop=true to proceed.');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);
    console.log(`   📝 Index name: ${indexName}`);

    // Check if table exists
    const tableExists = await checkTableExists(schema, table);
    if (!tableExists) {
      throw new Error(`Table "${schema}.${table}" does not exist`);
    }

    // Check if index exists
    const indexExists = await checkIndexExists(schema, table, indexName);
    if (!indexExists) {
      throw new Error(`Index "${indexName}" does not exist on table "${schema}.${table}"`);
    }

    // Get comprehensive index information
    const indexInfo = await getIndexInfo(schema, table, indexName);
    console.log(`   📊 Index details:`);
    console.log(`      - Type: ${indexInfo.type}`);
    console.log(`      - Unique: ${indexInfo.isUnique}`);
    console.log(`      - Clustered: ${indexInfo.isClustered}`);
    console.log(`      - Columns: ${indexInfo.columns.join(', ')}`);

    // SAFETY CHECK: Cannot drop primary key or unique constraint indexes
    if (indexInfo.isPrimaryKey) {
      throw new Error(
        `Cannot drop index "${indexName}" because it is a PRIMARY KEY constraint. ` +
        `Use ALTER TABLE ${schema}.${table} DROP CONSTRAINT ${indexName} instead.`
      );
    }

    if (indexInfo.isUniqueConstraint) {
      throw new Error(
        `Cannot drop index "${indexName}" because it is a UNIQUE constraint. ` +
        `Use ALTER TABLE ${schema}.${table} DROP CONSTRAINT ${indexName} instead.`
      );
    }

    // Warn if dropping clustered index (affects physical storage)
    if (indexInfo.isClustered) {
      console.warn(`   ⚠️  WARNING: Dropping CLUSTERED index will affect table's physical storage organization!`);
    }

    // Build and execute DROP INDEX
    const query = `DROP INDEX ${indexName} ON ${schema}.${table}`;
    console.log(`   📝 Executing: ${query}`);

    await connection.query(query);

    const duration = Date.now() - startTime;
    console.log(`✅ drop_index completed in ${duration}ms`);
    console.log(`   🗑️  Index "${indexName}" dropped from ${schema}.${table}`);

    return {
      success: true,
      index: {
        name: indexName,
        table: {
          schema: schema,
          name: table,
          fullName: `${schema}.${table}`
        },
        type: indexInfo.type,
        wasUnique: indexInfo.isUnique,
        wasClustered: indexInfo.isClustered,
        columns: indexInfo.columns
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ drop_index failed after ${duration}ms`);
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
 * Check if index exists on the table
 */
async function checkIndexExists(schema, table, indexName) {
  const query = `
    SELECT 1
    FROM sys.indexes i
    INNER JOIN sys.tables t ON i.object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema 
      AND t.name = @table 
      AND i.name = @indexName
      AND i.type > 0
  `;

  try {
    const result = await connection.query(query, { schema, table, indexName });
    return result.recordset.length > 0;
  } catch (error) {
    console.error(`   ❌ Error checking index existence: ${error.message}`);
    return false;
  }
}

/**
 * Get comprehensive index information
 */
async function getIndexInfo(schema, table, indexName) {
  const query = `
    SELECT 
      i.name as index_name,
      i.type_desc as index_type,
      i.is_unique,
      i.is_primary_key,
      i.is_unique_constraint,
      STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) as columns
    FROM sys.indexes i
    INNER JOIN sys.tables t ON i.object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
    INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
    WHERE s.name = @schema 
      AND t.name = @table 
      AND i.name = @indexName
    GROUP BY i.name, i.type_desc, i.is_unique, i.is_primary_key, i.is_unique_constraint
  `;

  try {
    const result = await connection.query(query, { schema, table, indexName });
    
    if (result.recordset.length > 0) {
      const row = result.recordset[0];
      return {
        name: row.index_name,
        type: row.index_type,
        isUnique: row.is_unique,
        isPrimaryKey: row.is_primary_key,
        isUniqueConstraint: row.is_unique_constraint,
        isClustered: row.index_type === 'CLUSTERED',
        columns: row.columns ? row.columns.split(', ') : []
      };
    }

    // Fallback if detailed query fails
    return {
      name: indexName,
      type: 'UNKNOWN',
      isUnique: false,
      isPrimaryKey: false,
      isUniqueConstraint: false,
      isClustered: false,
      columns: []
    };

  } catch (error) {
    console.error(`   ❌ Error getting index info: ${error.message}`);
    
    // Return safe defaults
    return {
      name: indexName,
      type: 'UNKNOWN',
      isUnique: false,
      isPrimaryKey: false,
      isUniqueConstraint: false,
      isClustered: false,
      columns: []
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
      throw new Error(`Invalid table name format: "${tableName}". Expected "schema.table" or "table"`);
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

    if (result.recordset.length > 1) {
      console.warn(`   ⚠️  Table "${tableName}" exists in multiple schemas, using first match`);
    }

    return result.recordset[0].schema_name;

  } catch (error) {
    throw new Error(`Failed to detect schema: ${error.message}`);
  }
}

module.exports = dropIndex;