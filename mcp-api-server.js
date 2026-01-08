// mcp-api-server.js
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

// Import MCP Servers
const mssqlServer = require('./mcp/servers/mssql/index');
const postgresServer = require('./mcp/servers/postgres/index');

const app = express();
const PORT = process.env.PORT || 8080;

// Middleware
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key']
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: 'Too many requests, please try again later' }
});
app.use('/api/', limiter);

// Authentication
function authenticateApiKey(req, res, next) {
  const apiKey = req.headers['x-api-key'] || req.headers['authorization']?.replace('Bearer ', '');
  
  if (process.env.REQUIRE_API_KEY === 'true') {
    if (!apiKey) {
      return res.status(401).json({ 
        error: 'API key required',
        message: 'Please provide X-API-Key header' 
      });
    }
    
    const validApiKeys = process.env.API_KEYS?.split(',') || [];
    if (!validApiKeys.includes(apiKey)) {
      return res.status(403).json({ 
        error: 'Invalid API key',
        message: 'The provided API key is not authorized' 
      });
    }
  }
  
  next();
}

app.use('/api/', authenticateApiKey);

// Session Management
const activeSessions = new Map();

function getOrCreateSession(sessionId, serverType) {
  if (!sessionId) {
    sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
  
  const key = `${sessionId}_${serverType}`;
  
  if (!activeSessions.has(key)) {
    activeSessions.set(key, {
      sessionId,
      serverType,
      initialized: false,
      createdAt: new Date(),
      lastUsed: new Date()
    });
  } else {
    const session = activeSessions.get(key);
    session.lastUsed = new Date();
  }
  
  return activeSessions.get(key);
}

setInterval(() => {
  const now = Date.now();
  const maxAge = 30 * 60 * 1000;
  
  for (const [key, session] of activeSessions.entries()) {
    if (now - session.lastUsed.getTime() > maxAge) {
      console.log(`Cleaning up old session: ${key}`);
      activeSessions.delete(key);
    }
  }
}, 30 * 60 * 1000);

// Routes
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    version: '1.0.0'
  });
});

app.get('/', (req, res) => {
  res.json({
    name: 'MCP Database API Server',
    version: '1.0.0',
    description: 'REST API wrapper for MCP Database Servers',
    mode: 'Frontend sends credentials (Approach 1)',
    endpoints: {
      mssql: {
        tools: 'GET /api/mssql/tools',
        initialize: 'POST /api/mssql/initialize',
        execute: 'POST /api/mssql/execute',
        disconnect: 'POST /api/mssql/disconnect'
      },
      postgres: {
        tools: 'GET /api/postgres/tools',
        initialize: 'POST /api/postgres/initialize',
        execute: 'POST /api/postgres/execute',
        disconnect: 'POST /api/postgres/disconnect'
      }
    }
  });
});

// MSSQL Endpoints
app.get('/api/mssql/tools', (req, res) => {
  try {
    const tools = mssqlServer.getToolDefinitions();
    res.json({
      success: true,
      server: 'mssql',
      count: tools.length,
      tools: tools
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/mssql/initialize', async (req, res) => {
  try {
    const { credentials, sessionId } = req.body;
    
    if (!credentials) {
      return res.status(400).json({
        success: false,
        error: 'Database credentials required',
        required: ['server', 'database', 'user', 'password']
      });
    }
    
    const session = getOrCreateSession(sessionId, 'mssql');
    const result = await mssqlServer.initialize(credentials);
    
    if (result.success) {
      session.initialized = true;
      session.credentials = credentials;
    }
    
    res.json({
      ...result,
      sessionId: session.sessionId
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/mssql/execute', async (req, res) => {
  try {
    const { tool, arguments: args, sessionId } = req.body;
    
    if (!tool) {
      return res.status(400).json({
        success: false,
        error: 'Tool name required'
      });
    }
    
    const session = getOrCreateSession(sessionId, 'mssql');
    
    if (!session.initialized) {
      return res.status(400).json({
        success: false,
        error: 'Connection not initialized',
        message: 'Please call /api/mssql/initialize first'
      });
    }
    
    const result = await mssqlServer.executeTool(tool, args || {});
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/mssql/disconnect', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (sessionId) {
      const key = `${sessionId}_mssql`;
      activeSessions.delete(key);
    }
    
    await mssqlServer.shutdown();
    
    res.json({
      success: true,
      message: 'Disconnected from MSSQL server'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// PostgreSQL Endpoints (same pattern as MSSQL)
app.get('/api/postgres/tools', (req, res) => {
  try {
    const tools = postgresServer.getToolDefinitions();
    res.json({
      success: true,
      server: 'postgres',
      count: tools.length,
      tools: tools
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/postgres/initialize', async (req, res) => {
  try {
    const { credentials, sessionId } = req.body;
    
    if (!credentials) {
      return res.status(400).json({
        success: false,
        error: 'Database credentials required',
        required: ['host', 'database', 'user', 'password']
      });
    }
    
    const session = getOrCreateSession(sessionId, 'postgres');
    const result = await postgresServer.initialize(credentials);
    
    if (result.success) {
      session.initialized = true;
      session.credentials = credentials;
    }
    
    res.json({
      ...result,
      sessionId: session.sessionId
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/postgres/execute', async (req, res) => {
  try {
    const { tool, arguments: args, sessionId } = req.body;
    
    if (!tool) {
      return res.status(400).json({
        success: false,
        error: 'Tool name required'
      });
    }
    
    const session = getOrCreateSession(sessionId, 'postgres');
    
    if (!session.initialized) {
      return res.status(400).json({
        success: false,
        error: 'Connection not initialized',
        message: 'Please call /api/postgres/initialize first'
      });
    }
    
    const result = await postgresServer.executeTool(tool, args || {});
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/postgres/disconnect', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (sessionId) {
      const key = `${sessionId}_postgres`;
      activeSessions.delete(key);
    }
    
    await postgresServer.shutdown();
    
    res.json({
      success: true,
      message: 'Disconnected from PostgreSQL server'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Utility Endpoints
app.get('/api/status', (req, res) => {
  const mssqlStatus = mssqlServer.getStatus();
  const postgresStatus = postgresServer.getStatus();
  
  res.json({
    success: true,
    servers: {
      mssql: mssqlStatus,
      postgres: postgresStatus
    },
    activeSessions: activeSessions.size,
    memory: process.memoryUsage(),
    uptime: process.uptime()
  });
});

app.get('/api/sessions', (req, res) => {
  const sessions = Array.from(activeSessions.entries()).map(([key, session]) => ({
    key,
    sessionId: session.sessionId,
    serverType: session.serverType,
    initialized: session.initialized,
    createdAt: session.createdAt,
    lastUsed: session.lastUsed,
    ageMinutes: Math.round((Date.now() - session.createdAt.getTime()) / 60000)
  }));
  
  res.json({
    success: true,
    count: sessions.length,
    sessions
  });
});

// Error Handlers
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Cannot ${req.method} ${req.path}`
  });
});

app.use((err, req, res, next) => {
  console.error('Global Error Handler:', err);
  
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error'
  });
});

// Start Server
const server = app.listen(PORT, () => {
  console.log('='.repeat(60));
  console.log('🚀 MCP Database API Server Started');
  console.log('='.repeat(60));
  console.log(`📍 Server URL: http://localhost:${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔒 API Key Required: ${process.env.REQUIRE_API_KEY === 'true' ? 'Yes' : 'No'}`);
  console.log('='.repeat(60));
});

// Graceful Shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully...');
  server.close(async () => {
    try {
      await mssqlServer.shutdown();
      await postgresServer.shutdown();
      console.log('Database connections closed');
      process.exit(0);
    } catch (error) {
      console.error('Error during shutdown:', error);
      process.exit(1);
    }
  });
});

process.on('SIGINT', async () => {
  console.log('\nSIGINT received, shutting down gracefully...');
  server.close(async () => {
    try {
      await mssqlServer.shutdown();
      await postgresServer.shutdown();
      console.log('Database connections closed');
      process.exit(0);
    } catch (error) {
      console.error('Error during shutdown:', error);
      process.exit(1);
    }
  });
});

module.exports = app;