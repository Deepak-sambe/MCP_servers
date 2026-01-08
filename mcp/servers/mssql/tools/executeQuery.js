// mcp/servers/mssql/tools/executeQuery.js
// Tool: Execute SELECT queries with safety checks

const connection = require('../connection');

/**
 * Execute a SELECT query (read-only)
 * @param {string} query - SQL SELECT query
 * @param {number} limit - Maximum rows to return (default: 100, max: 10000)
 * @param {Object} params - Optional query parameters
 * @returns {Promise<Object>} Query results
 */
async function executeQuery(query, limit = 100, params = {}) {
  const startTime = Date.now();
  console.log(`🔍 Tool: execute_query - Starting...`);
  console.log(`   📝 Query: ${query.substring(0, 150)}${query.length > 150 ? '...' : ''}`);
  console.log(`   📊 Limit: ${limit}`);

  try {
    // Validate query
    const validation = validateQuery(query);
    if (!validation.valid) {
      throw new Error(`Query validation failed: ${validation.error}`);
    }

    // Enforce limits
    const safeLimit = Math.min(Math.max(1, limit), 10000);
    if (safeLimit !== limit) {
      console.log(`   ⚠️  Limit adjusted from ${limit} to ${safeLimit}`);
    }

    // Add TOP clause if needed
    let finalQuery = query;
    const trimmedQuery = query.trim().toUpperCase();
    
    if (!trimmedQuery.includes('TOP') && !trimmedQuery.includes('OFFSET') && !trimmedQuery.includes('FETCH')) {
      finalQuery = query.replace(/SELECT/i, `SELECT TOP ${safeLimit}`);
      console.log(`   ℹ️  Added TOP ${safeLimit} clause`);
    }

    // Execute query
    const result = await connection.query(finalQuery, params);

    const duration = Date.now() - startTime;
    console.log(`✅ execute_query completed in ${duration}ms`);
    console.log(`   📊 Returned ${result.recordset.length} rows`);

    return {
      success: true,
      rowCount: result.recordset.length,
      rows: result.recordset,
      columns: Object.keys(result.recordset[0] || {}),
      executionTimeMs: duration
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ execute_query failed after ${duration}ms`);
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
 * Validate query for safety
 */
function validateQuery(query) {
  const trimmed = query.trim().toUpperCase();

  // Must start with SELECT
  if (!trimmed.startsWith('SELECT')) {
    return {
      valid: false,
      error: 'Only SELECT queries are allowed. Use specific tools for INSERT, UPDATE, DELETE operations.'
    };
  }

  // Check for dangerous keywords
  const dangerousKeywords = [
    'DROP', 'TRUNCATE', 'DELETE', 'INSERT', 'UPDATE',
    'ALTER', 'CREATE', 'EXEC', 'EXECUTE', 'SP_', 'XP_'
  ];

  for (const keyword of dangerousKeywords) {
    if (trimmed.includes(keyword)) {
      return {
        valid: false,
        error: `Query contains dangerous keyword: ${keyword}`
      };
    }
  }

  // Check for comments that might hide malicious code
  if (trimmed.includes('--') || trimmed.includes('/*')) {
    console.warn(`   ⚠️  Query contains comments - review carefully`);
  }

  return { valid: true };
}

module.exports = executeQuery;