// mcp/servers/mssql/tools/createTable.js
// Tool: Create a new table (FIXED DEFAULT value handling)

const connection = require('../connection');

/**
 * Create a new table
 * @param {string} tableName - Table name (with or without schema)
 * @param {Array} columns - Array of column definitions
 * @param {string} schemaName - Optional explicit schema
 * @param {Object} options - Optional table options
 * @returns {Promise<Object>} Create result
 */
async function createTable(tableName, columns, schemaName = null, options = {}) {
  const startTime = Date.now();
  console.log(`🔨 Tool: create_table("${tableName}") - Starting...`);

  try {
    // Validate input
    if (!columns || !Array.isArray(columns) || columns.length === 0) {
      throw new Error('Columns array is required and must not be empty');
    }

    // Resolve schema and table
    const { schema, table } = await resolveSchemaAndTable(tableName, schemaName);
    console.log(`   📊 Creating table: ${schema}.${table}`);
    console.log(`   📝 Columns: ${columns.length}`);

    // Check if table already exists
    const exists = await checkTableExists(schema, table);
    if (exists) {
      throw new Error(`Table "${schema}.${table}" already exists`);
    }

    // Build column definitions
    const columnDefs = columns.map((col, idx) => {
      const def = buildColumnDefinition(col, idx);
      console.log(`   📝 Column ${idx + 1}: ${def}`);
      return def;
    });

    // Build CREATE TABLE statement
    let query = `
      CREATE TABLE ${schema}.${table} (
        ${columnDefs.join(',\n        ')}
      )
    `;

    console.log(`   📝 Executing CREATE TABLE...`);

    // Execute create
    await connection.query(query);

    const duration = Date.now() - startTime;
    console.log(`✅ create_table completed in ${duration}ms`);
    console.log(`   📊 Table "${schema}.${table}" created with ${columns.length} columns`);

    return {
      success: true,
      table: {
        schema: schema,
        name: table,
        fullName: `${schema}.${table}`,
        columnCount: columns.length
      },
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ create_table failed after ${duration}ms`);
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
 * Build column definition string
 * @param {Object} column - Column specification
 * @returns {string} Column definition
 */
function buildColumnDefinition(column, index) {
  // Validate column object
  if (!column || typeof column !== 'object') {
    throw new Error(`Column at index ${index} is not a valid object`);
  }

  if (!column.name || typeof column.name !== 'string') {
    throw new Error(`Column at index ${index} missing required "name" property`);
  }

  if (!column.type || typeof column.type !== 'string') {
    throw new Error(`Column "${column.name}" missing required "type" property`);
  }

  let def = `${column.name} ${column.type.toUpperCase()}`;

  // Add length/precision for types that need it
  if (column.length) {
    if (column.type.toUpperCase().includes('CHAR') || 
        column.type.toUpperCase().includes('BINARY')) {
      def += `(${column.length})`;
    }
  }

  if (column.precision !== undefined) {
    if (column.scale !== undefined) {
      def += `(${column.precision}, ${column.scale})`;
    } else {
      def += `(${column.precision})`;
    }
  }

  // Add IDENTITY
  if (column.identity) {
    const seed = column.identitySeed || 1;
    const increment = column.identityIncrement || 1;
    def += ` IDENTITY(${seed}, ${increment})`;
  }

  // Add NULL/NOT NULL
  if (column.nullable === false || column.notNull === true) {
    def += ' NOT NULL';
  } else if (column.nullable === true) {
    def += ' NULL';
  }

  // Add PRIMARY KEY
  if (column.primaryKey === true) {
    def += ' PRIMARY KEY';
  }

  // Add UNIQUE
  if (column.unique === true) {
    def += ' UNIQUE';
  }

  // Add DEFAULT - FIXED: Handle SQL functions properly
  if (column.default !== undefined) {
    // List of SQL functions that shouldn't be quoted
    const sqlFunctions = [
      'GETDATE()',
      'GETUTCDATE()',
      'SYSDATETIME()',
      'CURRENT_TIMESTAMP',
      'NEWID()',
      'NEWSEQUENTIALID()',
      'USER_NAME()',
      'SUSER_NAME()',
      'SYSTEM_USER'
    ];
    
    const defaultValue = String(column.default).trim();
    const upperDefault = defaultValue.toUpperCase();
    
    // Check if it's a SQL function (don't quote)
    const isSqlFunction = sqlFunctions.some(func => 
      upperDefault === func || upperDefault.includes(func)
    );
    
    if (isSqlFunction) {
      // SQL functions - no quotes
      def += ` DEFAULT ${defaultValue}`;
    } else if (typeof column.default === 'string') {
      // String literals - add quotes
      def += ` DEFAULT '${column.default}'`;
    } else if (typeof column.default === 'number') {
      // Numbers - no quotes
      def += ` DEFAULT ${column.default}`;
    } else if (typeof column.default === 'boolean') {
      // Booleans - convert to 0/1
      def += ` DEFAULT ${column.default ? 1 : 0}`;
    } else {
      // Other types - convert to string
      def += ` DEFAULT ${column.default}`;
    }
  }

  return def;
}

/**
 * Check if table already exists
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

  // For CREATE, default to 'dbo' instead of auto-detect
  console.log(`   ✓ Using default schema: dbo.${tableName}`);
  return { schema: 'dbo', table: tableName };
}

module.exports = createTable;