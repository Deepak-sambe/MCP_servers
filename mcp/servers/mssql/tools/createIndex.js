// mcp/servers/mssql/tools/createIndex.js
// Tool: Create an index on a table

const connection = require('../connection');

/**
 * Create an index on a table
 * @param {string} indexName - Name of the index
 * @param {string} tableName - Table name (with or without schema)
 * @param {Array<string>|string} columns - Column(s) to index
 * @param {Object} options - Index options
 * @param {boolean} options.unique - Create unique index (default: false)
 * @param {boolean} options.clustered - Create clustered index (default: false)
 * @param {string} options.where - Filter condition for filtered index
 * @param {Array<string>} options.include - Columns to include in index
 * @param {string} schemaName - Optional explicit schema
 * @returns {Promise<Object>} Create index result
 */
async function createIndex(indexName, tableName, columns, options = {}, schemaName = null) {
  const startTime = Date.now();
  console.log(`🔍 Tool: create_index("${indexName}") - Starting...`);

  try {
    // Validate input
    if (!indexName || typeof indexName !== 'string') {
      throw new Error('Index name is required');
    }

    if (!columns) {
      throw new Error('Columns parameter is required');
    }

    // Normalize columns to array
    const columnArray = Array.isArray(columns) ? columns : [columns];
    if (columnArray.length === 0) {
      throw new Error('At least one column is required');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);
    console.log(`   📝 Index name: ${indexName}`);
    console.log(`   📝 Columns: ${columnArray.join(', ')}`);

    // Check if table exists
    const tableExists = await checkTableExists(schema, table);
    if (!tableExists) {
      throw new Error(`Table "${schema}.${table}" does not exist`);
    }

    // Check if index already exists
    const indexExists = await checkIndexExists(schema, table, indexName);
    if (indexExists) {
      throw new Error(`Index "${indexName}" already exists on table "${schema}.${table}"`);
    }

    // Verify columns exist in table
    await validateColumns(schema, table, columnArray);

    // Build CREATE INDEX statement
    const query = buildCreateIndexQuery(
      indexName,
      schema,
      table,
      columnArray,
      options
    );

    console.log(`   📝 Executing CREATE INDEX...`);
    console.log(`   SQL: ${query}`);

    // Execute create index
    await connection.query(query);

    const duration = Date.now() - startTime;
    console.log(`✅ create_index completed in ${duration}ms`);
    console.log(`   📊 Index "${indexName}" created on ${schema}.${table}`);

    return {
      success: true,
      index: {
        name: indexName,
        table: {
          schema: schema,
          name: table,
          fullName: `${schema}.${table}`
        },
        columns: columnArray,
        isUnique: options.unique || false,
        isClustered: options.clustered || false,
        isFiltered: !!options.where,
        hasIncludedColumns: !!(options.include && options.include.length > 0)
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ create_index failed after ${duration}ms`);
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
 * Build CREATE INDEX query
 */
function buildCreateIndexQuery(indexName, schema, table, columns, options) {
  let query = 'CREATE';

  // Add UNIQUE
  if (options.unique) {
    query += ' UNIQUE';
  }

  // Add CLUSTERED/NONCLUSTERED
  if (options.clustered) {
    query += ' CLUSTERED';
  } else {
    query += ' NONCLUSTERED';
  }

  // Add INDEX name and table
  query += ` INDEX ${indexName} ON ${schema}.${table}`;

  // Add columns
  query += ` (${columns.join(', ')})`;

  // Add INCLUDE columns (covering index)
  if (options.include && options.include.length > 0) {
    query += ` INCLUDE (${options.include.join(', ')})`;
  }

  // Add WHERE clause (filtered index)
  if (options.where) {
    query += ` WHERE ${options.where}`;
  }

  return query;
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
 * Check if index already exists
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
 * Validate that columns exist in the table
 */
async function validateColumns(schema, table, columns) {
  const query = `
    SELECT c.name
    FROM sys.columns c
    INNER JOIN sys.tables t ON c.object_id = t.object_id
    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
    WHERE s.name = @schema 
      AND t.name = @table
      AND c.name IN (${columns.map((_, i) => `@col${i}`).join(', ')})
  `;

  const params = { schema, table };
  columns.forEach((col, i) => {
    params[`col${i}`] = col;
  });

  try {
    const result = await connection.query(query, params);
    const foundColumns = result.recordset.map(row => row.name);

    const missingColumns = columns.filter(col => !foundColumns.includes(col));
    if (missingColumns.length > 0) {
      throw new Error(`Columns not found in table: ${missingColumns.join(', ')}`);
    }

  } catch (error) {
    throw error;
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

module.exports = createIndex;