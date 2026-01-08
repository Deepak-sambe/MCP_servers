// mcp/servers/postgres/tools/listTables.js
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

  // Fixed query - properly qualify all column references
  let query = `
    SELECT 
      n.nspname as schema_name,
      c.relname as table_name,
      c.oid as table_oid,
      obj_description(c.oid, 'pg_class') as table_comment
    FROM pg_class c
    JOIN pg_namespace n ON c.relnamespace = n.oid
    WHERE c.relkind = 'r'
      AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
      AND n.nspname NOT LIKE 'pg_temp%'
  `;

  const params = [];
  let paramIndex = 1;

  // Add schema filter
  if (schemaFilter) {
    query += ` AND n.nspname = $${paramIndex}`;
    params.push(schemaFilter);
    paramIndex++;
  }

  query += ` ORDER BY n.nspname, c.relname`;

  try {
    let result;
    
    if (includeRowCount) {
      // Get row counts separately for better performance
      const tablesResult = await connection.query(query, params);
      const tables = [];
      
      for (const row of tablesResult.rows) {
        const countQuery = `SELECT count(*) as count FROM "${row.schema_name}"."${row.table_name}"`;
        try {
          const countResult = await connection.query(countQuery);
          tables.push({
            schema: row.schema_name,
            name: row.table_name,
            fullName: `${row.schema_name}.${row.table_name}`,
            tableOid: row.table_oid,
            comment: row.table_comment,
            rowCount: parseInt(countResult.rows[0].count)
          });
        } catch (error) {
          tables.push({
            schema: row.schema_name,
            name: row.table_name,
            fullName: `${row.schema_name}.${row.table_name}`,
            tableOid: row.table_oid,
            comment: row.table_comment,
            rowCount: 0
          });
        }
      }
      result = { rows: tables };
    } else {
      result = await connection.query(query, params);
      result.rows = result.rows.map(row => ({
        schema: row.schema_name,
        name: row.table_name,
        fullName: `${row.schema_name}.${row.table_name}`,
        tableOid: row.table_oid,
        comment: row.table_comment
      }));
    }

    const tables = result.rows;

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