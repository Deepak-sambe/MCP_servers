// mcp/servers/mssql/tools/describeTable.js
// Tool: Get comprehensive table schema information

const connection = require('../connection');

/**
 * Describe a table's complete schema
 * @param {string} tableName - Table name (with or without schema)
 * @param {string} schemaName - Optional: explicit schema name
 * @returns {Promise<Object>} Complete table schema information
 */
async function describeTable(tableName, schemaName = null) {
  const startTime = Date.now();
  console.log(`🔍 Tool: describe_table("${tableName}", schema="${schemaName}") - Starting...`);

  try {
    // Resolve schema and table name
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Resolved to: ${schema}.${table}`);

    // Get columns
    const columns = await getTableColumns(schema, table);
    if (columns.length === 0) {
      throw new Error(`Table "${schema}.${table}" not found`);
    }

    // Get indexes
    const indexes = await getTableIndexes(schema, table);

    // Get foreign keys
    const foreignKeys = await getTableForeignKeys(schema, table);

    // Get table metadata
    const metadata = await getTableMetadata(schema, table);

    const duration = Date.now() - startTime;
    console.log(`✅ describe_table completed in ${duration}ms`);
    console.log(`   📊 ${columns.length} columns, ${indexes.length} indexes, ${foreignKeys.length} foreign keys`);

    return {
      success: true,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`,
        columnCount: columns.length,
        columns: columns,
        indexes: indexes,
        foreignKeys: foreignKeys,
        metadata: metadata
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ describe_table failed after ${duration}ms`);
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
  let schema;
  let table;

  if (schemaName) {
    // Explicit schema provided
    schema = schemaName;
    table = tableName.includes('.') ? tableName.split('.')[1] : tableName;
  } else if (tableName.includes('.')) {
    // Schema in table name
    [schema, table] = tableName.split('.');
  } else {
    // Auto-detect schema
    schema = await detectTableSchema(tableName);
    table = tableName;
  }

  return { schema, table };
}

/**
 * Detect which schema a table belongs to
 */
async function detectTableSchema(tableName) {
  const query = `
    SELECT TOP 1 s.name as schema_name
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE t.name = @tableName
    ORDER BY 
      CASE s.name 
        WHEN 'dbo' THEN 1
        ELSE 2 
      END
  `;

  try {
    const result = await connection.query(query, { tableName });
    if (result.recordset.length > 0) {
      return result.recordset[0].schema_name;
    }
    return 'dbo';
  } catch (error) {
    console.warn(`   ⚠️  Schema detection failed, using 'dbo': ${error.message}`);
    return 'dbo';
  }
}

/**
 * Get table columns with detailed information
 */
async function getTableColumns(schema, table) {
  const query = `
    SELECT 
      c.COLUMN_NAME,
      c.ORDINAL_POSITION,
      c.DATA_TYPE,
      c.CHARACTER_MAXIMUM_LENGTH,
      c.NUMERIC_PRECISION,
      c.NUMERIC_SCALE,
      c.IS_NULLABLE,
      c.COLUMN_DEFAULT,
      CASE 
        WHEN pk.COLUMN_NAME IS NOT NULL THEN 'YES'
        ELSE 'NO'
      END AS IS_PRIMARY_KEY,
      CASE
        WHEN ic.column_id IS NOT NULL THEN 'YES'
        ELSE 'NO'
      END AS IS_IDENTITY,
      ic.seed_value as IDENTITY_SEED,
      ic.increment_value as IDENTITY_INCREMENT
    FROM INFORMATION_SCHEMA.COLUMNS c
    LEFT JOIN (
      SELECT ku.COLUMN_NAME, ku.TABLE_SCHEMA, ku.TABLE_NAME
      FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
      JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE ku
        ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME
      WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
    ) pk ON c.COLUMN_NAME = pk.COLUMN_NAME 
        AND c.TABLE_SCHEMA = pk.TABLE_SCHEMA 
        AND c.TABLE_NAME = pk.TABLE_NAME
    LEFT JOIN sys.tables t ON t.name = c.TABLE_NAME
    LEFT JOIN sys.schemas s ON s.schema_id = t.schema_id AND s.name = c.TABLE_SCHEMA
    LEFT JOIN sys.identity_columns ic ON ic.object_id = t.object_id 
        AND ic.name = c.COLUMN_NAME
    WHERE c.TABLE_SCHEMA = @schema
      AND c.TABLE_NAME = @table
    ORDER BY c.ORDINAL_POSITION
  `;

  const result = await connection.query(query, { schema, table });
  
  return result.recordset.map(row => ({
    name: row.COLUMN_NAME,
    position: row.ORDINAL_POSITION,
    dataType: row.DATA_TYPE,
    maxLength: row.CHARACTER_MAXIMUM_LENGTH,
    precision: row.NUMERIC_PRECISION,
    scale: row.NUMERIC_SCALE,
    nullable: row.IS_NULLABLE === 'YES',
    default: row.COLUMN_DEFAULT,
    isPrimaryKey: row.IS_PRIMARY_KEY === 'YES',
    isIdentity: row.IS_IDENTITY === 'YES',
    identitySeed: row.IDENTITY_SEED,
    identityIncrement: row.IDENTITY_INCREMENT
  }));
}

/**
 * Get table indexes
 */
async function getTableIndexes(schema, table) {
  const query = `
    SELECT 
      i.name as index_name,
      i.type_desc as index_type,
      i.is_unique,
      i.is_primary_key,
      STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) as columns
    FROM sys.indexes i
    INNER JOIN sys.tables t ON i.object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
    INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
    WHERE s.name = @schema
      AND t.name = @table
      AND i.type > 0
    GROUP BY i.name, i.type_desc, i.is_unique, i.is_primary_key
    ORDER BY i.is_primary_key DESC, i.name
  `;

  const result = await connection.query(query, { schema, table });
  
  return result.recordset.map(row => ({
    name: row.index_name,
    type: row.index_type,
    isUnique: row.is_unique,
    isPrimaryKey: row.is_primary_key,
    columns: row.columns
  }));
}

/**
 * Get table foreign keys
 */
async function getTableForeignKeys(schema, table) {
  const query = `
    SELECT 
      fk.name as constraint_name,
      OBJECT_SCHEMA_NAME(fk.parent_object_id) as from_schema,
      OBJECT_NAME(fk.parent_object_id) as from_table,
      COL_NAME(fkc.parent_object_id, fkc.parent_column_id) as from_column,
      OBJECT_SCHEMA_NAME(fk.referenced_object_id) as to_schema,
      OBJECT_NAME(fk.referenced_object_id) as to_table,
      COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) as to_column
    FROM sys.foreign_keys fk
    INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
    INNER JOIN sys.tables t ON fk.parent_object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema
      AND t.name = @table
    ORDER BY fk.name
  `;

  const result = await connection.query(query, { schema, table });
  
  return result.recordset.map(row => ({
    name: row.constraint_name,
    fromTable: `${row.from_schema}.${row.from_table}`,
    fromColumn: row.from_column,
    toTable: `${row.to_schema}.${row.to_table}`,
    toColumn: row.to_column
  }));
}

/**
 * Get table metadata
 */
async function getTableMetadata(schema, table) {
  const query = `
    SELECT 
      t.create_date,
      t.modify_date,
      p.rows as row_count
    FROM sys.tables t
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    LEFT JOIN (
      SELECT object_id, SUM(rows) as rows
      FROM sys.partitions
      WHERE index_id IN (0, 1)
      GROUP BY object_id
    ) p ON t.object_id = p.object_id
    WHERE s.name = @schema
      AND t.name = @table
  `;

  const result = await connection.query(query, { schema, table });
  
  if (result.recordset.length > 0) {
    const row = result.recordset[0];
    return {
      createdDate: row.create_date,
      modifiedDate: row.modify_date,
      rowCount: row.row_count
    };
  }
  
  return null;
}

module.exports = describeTable;