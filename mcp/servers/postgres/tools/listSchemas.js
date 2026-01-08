// mcp/servers/postgres/tools/listSchemas.js
// Tool: List all schemas in the database

const connection = require('../connection');

/**
 * List all schemas in the database
 * @returns {Promise<Object>} Result with schema list and metadata
 */
async function listSchemas() {
  const startTime = Date.now();
  console.log('🔍 Tool: list_schemas - Starting...');

  const query = `
    SELECT 
      n.nspname as schema_name,
      r.rolname as owner_name,
      n.oid as schema_id,
      COUNT(c.relname) as table_count
    FROM pg_namespace n
    LEFT JOIN pg_roles r ON n.nspowner = r.oid
    LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind = 'r'
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
      AND n.nspname NOT LIKE 'pg_temp%'
      AND n.nspname NOT LIKE 'pg_toast_temp%'
    GROUP BY n.nspname, r.rolname, n.oid
    ORDER BY n.nspname
  `;

  try {
    const result = await connection.query(query);
    
    const schemas = result.rows.map(row => ({
      name: row.schema_name,
      owner: row.owner_name,
      schemaId: row.schema_id,
      tableCount: parseInt(row.table_count)
    }));

    const duration = Date.now() - startTime;
    console.log(`✅ list_schemas completed in ${duration}ms`);
    console.log(`📊 Found ${schemas.length} schemas`);
    schemas.forEach(s => {
      console.log(`   📁 ${s.name} (${s.tableCount} tables)`);
    });

    return {
      success: true,
      count: schemas.length,
      schemas: schemas,
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ list_schemas failed after ${duration}ms`);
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

module.exports = listSchemas;