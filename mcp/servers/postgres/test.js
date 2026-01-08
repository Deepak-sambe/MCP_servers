// test.js
// Test script for PostgreSQL MCP Server

const postgresServer = require('./index');

// ANSI color codes for pretty output
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m'
};

function log(color, message) {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logSection(title) {
  console.log('\n' + '='.repeat(80));
  log('cyan', `  ${title}`);
  console.log('='.repeat(80));
}

function logTest(testName) {
  console.log('\n' + '-'.repeat(80));
  log('blue', `Testing: ${testName}`);
  console.log('-'.repeat(80));
}

function logSuccess(message) {
  log('green', `✅ ${message}`);
}

function logError(message) {
  log('red', `❌ ${message}`);
}

function logWarning(message) {
  log('yellow', `⚠️  ${message}`);
}

async function runTests() {
  // =============================================================================
  // CONFIGURATION - UPDATE WITH YOUR DATABASE DETAILS
  // =============================================================================
  
  const dbConfig = {
    // Option 1: Individual parameters
    host: 'aws-1-ap-south-1.pooler.supabase.com',
    port: 6543,
    database: 'postgres',
    user: 'postgres.tureiwrabbvkrynomxsn',
    password: 'Sanjit@121024',
    ssl: true,  // Use SSL for Azure PostgreSQL
    
    // Option 2: Or use connection string (comment out above if using this)
    // connectionString: 'postgresql://user:password@host:5432/database?sslmode=require'
  };

  logSection('POSTGRESQL MCP SERVER TEST SUITE');
  log('yellow', 'Make sure to update dbConfig with your actual database credentials!\n');

  try {
    // =========================================================================
    // TEST 1: Initialize Server
    // =========================================================================
    logTest('Initialize PostgreSQL Server');
    
    const initResult = await postgresServer.initialize(dbConfig);
    
    if (initResult.success) {
      logSuccess('Server initialized successfully');
      console.log('   Server:', initResult.server);
      console.log('   Version:', initResult.version);
      console.log('   Tools:', initResult.toolCount);
    } else {
      logError('Server initialization failed');
      return;
    }

    // =========================================================================
    // TEST 2: List Schemas
    // =========================================================================
    logTest('List Schemas');
    
    const schemasResult = await postgresServer.executeTool('postgres_list_schemas', {});
    
    if (schemasResult.success) {
      logSuccess(`Found ${schemasResult.count} schemas`);
      schemasResult.schemas.forEach(schema => {
        console.log(`   📁 ${schema.name} (${schema.tableCount} tables)`);
      });
    } else {
      logError(`Failed: ${schemasResult.error}`);
    }

    // =========================================================================
    // TEST 3: List Tables
    // =========================================================================
    logTest('List Tables');
    
    const tablesResult = await postgresServer.executeTool('postgres_list_tables', {
      includeRowCount: true
    });
    
    if (tablesResult.success) {
      logSuccess(`Found ${tablesResult.totalTables} tables across ${tablesResult.schemaCount} schemas`);
      
      // Show first 10 tables
      const tablesToShow = tablesResult.tables.slice(0, 10);
      tablesToShow.forEach(table => {
        console.log(`   📊 ${table.fullName} (${table.rowCount || 0} rows)`);
      });
      
      if (tablesResult.tables.length > 10) {
        console.log(`   ... and ${tablesResult.tables.length - 10} more tables`);
      }
    } else {
      logError(`Failed: ${tablesResult.error}`);
    }

    // =========================================================================
    // TEST 4: Describe Table (if tables exist)
    // =========================================================================
    if (tablesResult.success && tablesResult.tables.length > 0) {
      const firstTable = tablesResult.tables[0];
      
      logTest(`Describe Table: ${firstTable.fullName}`);
      
      const describeResult = await postgresServer.executeTool('postgres_describe_table', {
        tableName: firstTable.fullName
      });
      
      if (describeResult.success) {
        logSuccess(`Table has ${describeResult.table.columnCount} columns`);
        console.log('\n   Columns:');
        describeResult.table.columns.forEach(col => {
          const pk = col.isPrimaryKey ? ' [PK]' : '';
          const nullable = col.nullable ? 'NULL' : 'NOT NULL';
          console.log(`   - ${col.name}: ${col.dataType} ${nullable}${pk}`);
        });
        
        if (describeResult.table.indexes.length > 0) {
          console.log('\n   Indexes:');
          describeResult.table.indexes.forEach(idx => {
            console.log(`   - ${idx.name} (${idx.type}): ${idx.columns.join(', ')}`);
          });
        }
      } else {
        logError(`Failed: ${describeResult.error}`);
      }
    }

    // =========================================================================
    // TEST 5: Create Test Table
    // =========================================================================
    logTest('Create Test Table');
    
    const testTableName = 'mcp_test_table_' + Date.now();
    
    const createTableResult = await postgresServer.executeTool('postgres_create_table', {
      tableName: testTableName,
      schemaName: 'public',
      columns: [
        {
          name: 'id',
          type: 'INTEGER',
          primaryKey: true,
          identity: true
        },
        {
          name: 'name',
          type: 'VARCHAR',
          length: 100,
          nullable: false
        },
        {
          name: 'email',
          type: 'VARCHAR',
          length: 255,
          nullable: true
        },
        {
          name: 'created_at',
          type: 'TIMESTAMP',
          default: 'NOW()',
          nullable: false
        }
      ]
    });
    
    if (createTableResult.success) {
      logSuccess(`Created table: ${createTableResult.table.fullName}`);
    } else {
      logError(`Failed: ${createTableResult.error}`);
      return; // Stop if table creation failed
    }

    // =========================================================================
    // TEST 6: Insert Data
    // =========================================================================
    logTest('Insert Data');
    
    const insertResult = await postgresServer.executeTool('postgres_insert_data', {
      tableName: testTableName,
      data: [
        { name: 'John Doe', email: 'john@example.com' },
        { name: 'Jane Smith', email: 'jane@example.com' },
        { name: 'Bob Wilson', email: null }
      ]
    });
    
    if (insertResult.success) {
      logSuccess(`Inserted ${insertResult.rowsInserted} rows`);
    } else {
      logError(`Failed: ${insertResult.error}`);
    }

    // =========================================================================
    // TEST 7: Read Data
    // =========================================================================
    logTest('Read Data');
    
    const readResult = await postgresServer.executeTool('postgres_read_data', {
      tableName: testTableName,
      options: {
        orderBy: 'id'
      }
    });
    
    if (readResult.success) {
      logSuccess(`Read ${readResult.rowCount} rows`);
      console.log('\n   Data:');
      readResult.rows.forEach(row => {
        console.log(`   - ID: ${row.id}, Name: ${row.name}, Email: ${row.email || 'NULL'}`);
      });
    } else {
      logError(`Failed: ${readResult.error}`);
    }

    // =========================================================================
    // TEST 8: Execute Query
    // =========================================================================
    logTest('Execute Query');
    
    const queryResult = await postgresServer.executeTool('postgres_execute_query', {
      query: `SELECT name, email FROM ${testTableName} WHERE email IS NOT NULL`,
      limit: 10
    });
    
    if (queryResult.success) {
      logSuccess(`Query returned ${queryResult.rowCount} rows`);
      console.log('   Columns:', queryResult.columns.join(', '));
    } else {
      logError(`Failed: ${queryResult.error}`);
    }

    // =========================================================================
    // TEST 9: Update Data
    // =========================================================================
    logTest('Update Data');
    
    const updateResult = await postgresServer.executeTool('postgres_update_data', {
      tableName: testTableName,
      data: {
        email: 'updated@example.com'
      },
      whereClause: 'name = @name',
      whereParams: {
        name: 'John Doe'
      }
    });
    
    if (updateResult.success) {
      logSuccess(`Updated ${updateResult.rowsAffected} rows`);
    } else {
      logError(`Failed: ${updateResult.error}`);
    }

    // =========================================================================
    // TEST 10: Create Index
    // =========================================================================
    logTest('Create Index');
    
    const createIndexResult = await postgresServer.executeTool('postgres_create_index', {
      indexName: 'idx_email',
      tableName: testTableName,
      columns: ['email'],
      options: {
        unique: false,
        method: 'btree'
      }
    });
    
    if (createIndexResult.success) {
      logSuccess(`Created index: ${createIndexResult.index.name}`);
    } else {
      logError(`Failed: ${createIndexResult.error}`);
    }

    // =========================================================================
    // TEST 11: Delete Data
    // =========================================================================
    logTest('Delete Data');
    
    const deleteResult = await postgresServer.executeTool('postgres_delete_data', {
      tableName: testTableName,
      whereClause: 'name = @name',
      whereParams: {
        name: 'Bob Wilson'
      }
    });
    
    if (deleteResult.success) {
      logSuccess(`Deleted ${deleteResult.rowsDeleted} rows`);
    } else {
      logError(`Failed: ${deleteResult.error}`);
    }

    // =========================================================================
    // TEST 12: Drop Index
    // =========================================================================
    logTest('Drop Index');
    
    const dropIndexResult = await postgresServer.executeTool('postgres_drop_index', {
      indexName: 'idx_email',
      tableName: testTableName,
      confirmDrop: true
    });
    
    if (dropIndexResult.success) {
      logSuccess(`Dropped index: ${dropIndexResult.index.name}`);
    } else {
      logError(`Failed: ${dropIndexResult.error}`);
    }

    // =========================================================================
    // TEST 13: Truncate Table
    // =========================================================================
    logTest('Truncate Table');
    
    const truncateResult = await postgresServer.executeTool('postgres_truncate_table', {
      tableName: testTableName,
      confirmTruncate: true
    });
    
    if (truncateResult.success) {
      logSuccess(`Truncated table, deleted ${truncateResult.table.rowsDeleted} rows`);
    } else {
      logError(`Failed: ${truncateResult.error}`);
    }

    // =========================================================================
    // TEST 14: Drop Table (Cleanup)
    // =========================================================================
    logTest('Drop Test Table (Cleanup)');
    
    const dropTableResult = await postgresServer.executeTool('postgres_drop_table', {
      tableName: testTableName,
      confirmDrop: true
    });
    
    if (dropTableResult.success) {
      logSuccess(`Dropped table: ${dropTableResult.table.fullName}`);
    } else {
      logError(`Failed: ${dropTableResult.error}`);
    }

    // =========================================================================
    // FINAL STATUS
    // =========================================================================
    logSection('TEST SUITE COMPLETED');
    
    const status = postgresServer.getStatus();
    console.log('   Server Status:', status.initialized ? 'Initialized' : 'Not Initialized');
    console.log('   Connected:', status.connected ? 'Yes' : 'No');
    console.log('   Total Tools:', status.toolCount);
    
    if (status.poolStats) {
      console.log('   Pool Stats:');
      console.log('     - Total connections:', status.poolStats.total);
      console.log('     - Idle connections:', status.poolStats.idle);
      console.log('     - Waiting requests:', status.poolStats.waiting);
    }
    
    logSuccess('All tests completed!');

  } catch (error) {
    logError(`Test suite failed with error: ${error.message}`);
    console.error('\nFull error:', error);
  } finally {
    // =========================================================================
    // CLEANUP
    // =========================================================================
    logSection('CLEANUP');
    await postgresServer.shutdown();
    logSuccess('Server shutdown complete');
  }
}

// Run the tests
console.log('\n');
runTests().then(() => {
  console.log('\n');
  process.exit(0);
}).catch((error) => {
  console.error('\nUnhandled error:', error);
  process.exit(1);
});
