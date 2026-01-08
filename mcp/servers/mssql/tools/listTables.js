// mcp/servers/mssql/tools/listTables.js
// Tool: List all tables with comprehensive metadata

const connection = require('../connection');

/**
 * List all tables in the database
 * @param {string} schemaFilter - Optional: filter by specific schema
 * @param {boolean} includeRowCount - Optional: include row counts (slower)
 * @returns {Promise<Object>} Result with table list and metadata
 */
async function listTables(schemaFilter = null, includeRowCount = false) {
  const startTime = Date.now();
  console.log('🔍 Tool: list_tables - Starting...');
  if (schemaFilter) {
    console.log(`   📋 Schema filter: "${schemaFilter}"`);
  }
  if (includeRowCount) {
    console.log(`   📊 Including row counts (may be slow)`);
  }

  let query = `
    SELECT 
      s.name as schema_name,
      t.name as table_name,
      t.object_id,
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
    WHERE 1=1
  `;

  const params = {};

  // Add schema filter
  if (schemaFilter) {
    query += ` AND s.name = @schemaFilter`;
    params.schemaFilter = schemaFilter;
  }

  query += ` ORDER BY s.name, t.name`;

  try {
    const result = await connection.query(query, params);
    
    const tables = result.recordset.map(row => ({
      schema: row.schema_name,
      name: row.table_name,
      fullName: `${row.schema_name}.${row.table_name}`,
      objectId: row.object_id,
      rowCount: includeRowCount ? row.row_count : undefined,
      createdDate: row.create_date,
      modifiedDate: row.modify_date
    }));

    // Group by schema
    const tablesBySchema = {};
    tables.forEach(table => {
      if (!tablesBySchema[table.schema]) {
        tablesBySchema[table.schema] = [];
      }
      tablesBySchema[table.schema].push(table);
    });

    const schemas = Object.keys(tablesBySchema).sort();
    const totalRows = includeRowCount 
      ? tables.reduce((sum, t) => sum + (t.rowCount || 0), 0)
      : null;

    const duration = Date.now() - startTime;
    console.log(`✅ list_tables completed in ${duration}ms`);
    console.log(`📊 Found ${tables.length} tables across ${schemas.length} schemas`);
    schemas.forEach(schema => {
      const count = tablesBySchema[schema].length;
      const rows = includeRowCount 
        ? tablesBySchema[schema].reduce((sum, t) => sum + (t.rowCount || 0), 0)
        : null;
      const rowInfo = rows !== null ? `, ${rows.toLocaleString()} total rows` : '';
      console.log(`   📁 ${schema}: ${count} tables${rowInfo}`);
    });

    return {
      success: true,
      totalTables: tables.length,
      totalRows: totalRows,
      schemaCount: schemas.length,
      schemas: schemas,
      tablesBySchema: tablesBySchema,
      tables: tables,
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ list_tables failed after ${duration}ms`);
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

module.exports = listTables;