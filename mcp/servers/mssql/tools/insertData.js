// mcp/servers/mssql/tools/insertData.js
// Tool: Insert data into a table with full schema handling

const connection = require('../connection');

/**
 * Insert data into a table
 * @param {string} tableName - Table name (with or without schema)
 * @param {Object|Array} data - Data to insert (single object or array of objects)
 * @param {string} schemaName - Optional explicit schema
 * @returns {Promise<Object>} Insert result
 */
async function insertData(tableName, data, schemaName = null) {
  const startTime = Date.now();
  console.log(`➕ Tool: insert_data("${tableName}") - Starting...`);

  try {
    // Validate input
    if (!data) {
      throw new Error('Data parameter is required');
    }

    if (Array.isArray(data) && data.length === 0) {
      throw new Error('Data array is empty');
    }

    if (!Array.isArray(data) && typeof data === 'object' && Object.keys(data).length === 0) {
      throw new Error('Data object is empty');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Target table: ${schema}.${table}`);

    // Handle single object or array
    const records = Array.isArray(data) ? data : [data];
    console.log(`   📝 Processing ${records.length} record(s)`);

    let totalInserted = 0;
    const errors = [];

    // Insert each record
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      
      // Validate record
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        const error = `Record at index ${i} is not a valid object`;
        console.error(`   ❌ ${error}`);
        errors.push({ index: i, error });
        continue;
      }

      const columns = Object.keys(record);
      
      if (columns.length === 0) {
        const error = `Record at index ${i} has no columns`;
        console.warn(`   ⚠️  ${error}`);
        errors.push({ index: i, error });
        continue;
      }

      try {
        // Build parameterized INSERT query
        const paramNames = columns.map((col, idx) => `@param${i}_${idx}`);
        
        const query = `
          INSERT INTO ${schema}.${table} (${columns.join(', ')})
          VALUES (${paramNames.join(', ')})
        `;

        // Build parameters object
        const params = {};
        columns.forEach((col, idx) => {
          params[`param${i}_${idx}`] = record[col];
        });

        console.log(`   📝 Record ${i + 1}: Inserting columns: ${columns.join(', ')}`);

        // Execute insert
        const result = await connection.query(query, params);
        totalInserted += result.rowsAffected[0];
        
        console.log(`   ✅ Record ${i + 1}/${records.length} inserted successfully`);

      } catch (error) {
        const errorMsg = `Failed to insert record ${i + 1}: ${error.message}`;
        console.error(`   ❌ ${errorMsg}`);
        errors.push({ index: i, error: errorMsg, details: error.message });
      }
    }

    const duration = Date.now() - startTime;
    console.log(`✅ insert_data completed in ${duration}ms`);
    console.log(`   📊 Successfully inserted: ${totalInserted}/${records.length} row(s)`);
    
    if (errors.length > 0) {
      console.log(`   ⚠️  Errors: ${errors.length}`);
    }

    return {
      success: totalInserted > 0,
      rowsInserted: totalInserted,
      recordsProcessed: records.length,
      recordsFailed: errors.length,
      errors: errors.length > 0 ? errors : undefined,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ insert_data failed after ${duration}ms`);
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
 * Priority: explicit schemaName > schema.table format > auto-detect
 */
async function resolveSchemaAndTable(tableName, schemaName) {
  console.log(`   🔍 Resolving schema for table: "${tableName}", explicit schema: "${schemaName}"`);

  // Priority 1: Explicit schema parameter
  if (schemaName) {
    const table = tableName.includes('.') ? tableName.split('.')[1] : tableName;
    console.log(`   ✓ Using explicit schema: ${schemaName}.${table}`);
    return { schema: schemaName, table };
  }

  // Priority 2: Schema in table name (e.g., "sales.orders")
  if (tableName.includes('.')) {
    const parts = tableName.split('.');
    if (parts.length === 2) {
      console.log(`   ✓ Using schema from table name: ${parts[0]}.${parts[1]}`);
      return { schema: parts[0], table: parts[1] };
    } else {
      throw new Error(`Invalid table name format: "${tableName}". Expected format: "schema.table" or "table"`);
    }
  }

  // Priority 3: Auto-detect schema
  console.log(`   🔍 Auto-detecting schema for table: "${tableName}"`);
  const detectedSchema = await detectTableSchema(tableName);
  console.log(`   ✓ Auto-detected schema: ${detectedSchema}.${tableName}`);
  
  return { schema: detectedSchema, table: tableName };
}

/**
 * Detect which schema a table belongs to
 * Returns 'dbo' if table not found or multiple matches
 */
async function detectTableSchema(tableName) {
  const query = `
    SELECT s.name as schema_name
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
    
    if (result.recordset.length === 0) {
      console.warn(`   ⚠️  Table "${tableName}" not found in any schema, defaulting to 'dbo'`);
      return 'dbo';
    }

    if (result.recordset.length > 1) {
      console.warn(`   ⚠️  Table "${tableName}" exists in multiple schemas, preferring 'dbo'`);
    }

    return result.recordset[0].schema_name;

  } catch (error) {
    console.error(`   ❌ Schema detection failed: ${error.message}`);
    console.warn(`   ⚠️  Defaulting to 'dbo' schema`);
    return 'dbo';
  }
}

module.exports = insertData;