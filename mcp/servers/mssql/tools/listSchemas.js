// mcp/servers/mssql/tools/listSchemas.js
// Tool: List all schemas in the database (FIXED for older SQL Server versions)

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
      s.name as schema_name,
      u.name as owner_name,
      s.schema_id,
      COUNT(t.name) as table_count
    FROM sys.schemas s
    INNER JOIN sys.sysusers u ON u.uid = s.principal_id
    LEFT JOIN sys.tables t ON t.schema_id = s.schema_id
    WHERE s.name NOT IN (
      'db_owner', 'db_accessadmin', 'db_securityadmin',
      'db_ddladmin', 'db_backupoperator', 'db_datareader',
      'db_datawriter', 'db_denydatareader', 'db_denydatawriter',
      'sys', 'INFORMATION_SCHEMA', 'guest'
    )
    GROUP BY s.name, u.name, s.schema_id
    ORDER BY s.name
  `;

  try {
    const result = await connection.query(query);
    
    const schemas = result.recordset.map(row => ({
      name: row.schema_name,
      owner: row.owner_name,
      schemaId: row.schema_id,
      tableCount: row.table_count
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