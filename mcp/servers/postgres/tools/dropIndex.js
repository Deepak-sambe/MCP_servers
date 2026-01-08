// mcp/servers/postgres/tools/dropIndex.js
// Tool: Drop an index from a table with comprehensive checks

const connection = require('../connection');

/**
 * Drop an index from a table
 * @param {string} indexName - Name of the index to drop
 * @param {string} tableName - Table name (with or without schema) - optional for PostgreSQL
 * @param {string} schemaName - Optional explicit schema
 * @param {boolean} confirmDrop - Safety confirmation (default: false)
 * @returns {Promise<Object>} Drop index result
 */
async function dropIndex(indexName, tableName = null, schemaName = null, confirmDrop = false) {
  const startTime = Date.now();
  console.log(`🗑️ Tool: drop_index("${indexName}") - Starting...`);

  try {
    // Validate input
    if (!indexName || typeof indexName !== 'string' || indexName.trim().length === 0) {
      throw new Error('Index name is required and must be a non-empty string');
    }

    // SAFETY CHECK: Require confirmation for drop operations
    if (confirmDrop !== true) {
      console.warn(`   ⚠️  Drop operation requires confirmation`);
      throw new Error('Dropping an index requires confirmation. Set confirmDrop=true to proceed.');
    }

    // Get index information (including which table it belongs to)
    const indexInfo = await getIndexInfo(indexName, schemaName);
    
    if (!indexInfo) {
      throw new Error(`Index "${indexName}" does not exist${schemaName ? ` in schema "${schemaName}"` : ''}`);
    }

    console.log(`   📊 Index details:`);
    console.log(`      - Schema: ${indexInfo.schema}`);
    console.log(`      - Table: ${indexInfo.table}`);
    console.log(`      - Type: ${indexInfo.method}`);
    console.log(`      - Unique: ${indexInfo.isUnique}`);
    console.log(`      - Columns: ${indexInfo.columns.join(', ')}`);

    // SAFETY CHECK: Cannot drop primary key indexes
    if (indexInfo.isPrimaryKey) {
      throw new Error(
        `Cannot drop index "${indexName}" because it is a PRIMARY KEY constraint. ` +
        `Use ALTER TABLE ${indexInfo.schema}.${indexInfo.table} DROP CONSTRAINT to drop the constraint.`
      );
    }

    // Warn if dropping unique constraint
    if (indexInfo.isUniqueConstraint) {
      console.warn(`   ⚠️  WARNING: This is a UNIQUE constraint index!`);
    }

    // Build and execute DROP INDEX
    const query = `DROP INDEX "${indexInfo.schema}"."${indexName}"`;
    console.log(`   📝 Executing: ${query}`);

    await connection.query(query);

    const duration = Date.now() - startTime;
    console.log(`✅ drop_index completed in ${duration}ms`);
    console.log(`   🗑️  Index "${indexName}" dropped from ${indexInfo.schema}.${indexInfo.table}`);

    return {
      success: true,
      index: {
        name: indexName,
        table: {
          schema: indexInfo.schema,
          name: indexInfo.table,
          fullName: `${indexInfo.schema}.${indexInfo.table}`
        },
        method: indexInfo.method,
        wasUnique: indexInfo.isUnique,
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
 * Get comprehensive index information
 * In PostgreSQL, indexes are schema-level objects, so we can find them by name
 */
async function getIndexInfo(indexName, schemaName = null) {
  // Fixed query - using array_agg with proper aggregation
  let query = `
    SELECT 
      n.nspname as schema_name,
      t.relname as table_name,
      i.relname as index_name,
      am.amname as index_method,
      idx.indisunique as is_unique,
      idx.indisprimary as is_primary,
      idx.indisexclusion as is_exclusion,
      array_agg(a.attname ORDER BY array_position(idx.indkey, a.attnum)) as columns
    FROM pg_index idx
    JOIN pg_class i ON i.oid = idx.indexrelid
    JOIN pg_class t ON t.oid = idx.indrelid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    JOIN pg_am am ON i.relam = am.oid
    LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(idx.indkey)
    WHERE i.relname = $1
  `;

  const params = [indexName];

  if (schemaName) {
    query += ` AND n.nspname = $2`;
    params.push(schemaName);
  } else {
    // Exclude system schemas
    query += ` AND n.nspname NOT IN ('pg_catalog', 'information_schema')`;
  }

  query += ` GROUP BY n.nspname, t.relname, i.relname, am.amname, idx.indisunique, idx.indisprimary, idx.indisexclusion`;

  try {
    const result = await connection.query(query, params);
    
    if (result.rows.length === 0) {
      return null;
    }

    if (result.rows.length > 1) {
      console.warn(`   ⚠️  Multiple indexes found with name "${indexName}". Using first match.`);
    }

    const row = result.rows[0];
    
    // Check if it's actually a unique constraint (not just a unique index)
    const isUniqueConstraint = await checkIfUniqueConstraint(row.schema_name, row.table_name, indexName);

    // Handle columns array properly - filter out null values
    // array_agg can return an array with null values if LEFT JOIN doesn't match
    let columns = [];
    if (Array.isArray(row.columns)) {
      columns = row.columns.filter(c => c !== null);
    } else if (row.columns) {
      // In case it comes as a string (shouldn't with array_agg, but just in case)
      columns = [row.columns];
    }

    return {
      schema: row.schema_name,
      table: row.table_name,
      name: row.index_name,
      method: row.index_method,
      isUnique: row.is_unique,
      isPrimaryKey: row.is_primary,
      isUniqueConstraint: isUniqueConstraint,
      columns: columns
    };

  } catch (error) {
    console.error(`   ❌ Error getting index info: ${error.message}`);
    return null;
  }
}

/**
 * Check if index is actually a unique constraint
 */
async function checkIfUniqueConstraint(schema, table, indexName) {
  const query = `
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class cl ON con.conrelid = cl.oid
    JOIN pg_namespace n ON cl.relnamespace = n.oid
    WHERE n.nspname = $1
      AND cl.relname = $2
      AND con.contype = 'u'
      AND con.conname = $3
  `;

  try {
    const result = await connection.query(query, [schema, table, indexName]);
    return result.rows.length > 0;
  } catch (error) {
    return false;
  }
}

module.exports = dropIndex;