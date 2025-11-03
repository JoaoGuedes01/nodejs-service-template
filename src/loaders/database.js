const { Sequelize } = require('sequelize');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { createChildLogger } = require('../utils/logger');

const logger = createChildLogger({ module: 'database' });

let sequelize = null;
let isConnected = false;

/**
 * Create Sequelize instance with configuration
 */
const createSequelizeInstance = () => {
  const dbConfig = config.database;
  
  const sequelizeConfig = {
    host: dbConfig.host,
    port: dbConfig.port,
    dialect: dbConfig.dialect,
    logging: dbConfig.logging,
    pool: dbConfig.pool,
    define: dbConfig.define,
    dialectOptions: {}
  };

  // SSL configuration
  if (dbConfig.ssl) {
    sequelizeConfig.dialectOptions.ssl = {
      require: true,
      rejectUnauthorized: false
    };
  }

  // Create Sequelize instance
  const instance = new Sequelize(
    dbConfig.database,
    dbConfig.username,
    dbConfig.password,
    sequelizeConfig
  );

  // Add connection event handlers
  instance.addHook('afterConnect', () => {
    isConnected = true;
    logger.info('Database connected successfully');
  });

  instance.addHook('beforeDisconnect', () => {
    isConnected = false;
    logger.info('Database disconnecting');
  });

  return instance;
};

/**
 * Test database connection
 * @returns {Promise<boolean>} Connection success status
 */
const testConnection = async () => {
  if (!sequelize) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }

  try {
    await sequelize.authenticate();
    logger.info('Database connection has been established successfully');
    return true;
  } catch (error) {
    logger.error('Unable to connect to the database', error);
    throw error;
  }
};

/**
 * Load all models from the models directory
 * @param {string} modelsPath - Path to models directory
 * @returns {Object} Loaded models
 */
const loadModels = (modelsPath = path.join(__dirname, '../models')) => {
  const models = {};

  if (!fs.existsSync(modelsPath)) {
    logger.warn('Models directory not found', { path: modelsPath });
    return models;
  }

  const modelFiles = fs.readdirSync(modelsPath)
    .filter(file => 
      file.indexOf('.') !== 0 && 
      file !== 'index.js' && 
      file.slice(-3) === '.js'
    );

  modelFiles.forEach(file => {
    try {
      const modelPath = path.join(modelsPath, file);
      const modelDefiner = require(modelPath);
      
      if (typeof modelDefiner === 'function') {
        const model = modelDefiner(sequelize, Sequelize.DataTypes);
        if (model && model.name) {
          models[model.name] = model;
          logger.debug('Model loaded', { name: model.name, file });
        }
      }
    } catch (error) {
      logger.error('Error loading model', { file, error: error.message });
    }
  });

  // Set up associations
  Object.keys(models).forEach(modelName => {
    if (models[modelName].associate) {
      models[modelName].associate(models);
      logger.debug('Model associations set up', { model: modelName });
    }
  });

  logger.info('Models loaded successfully', { count: Object.keys(models).length });
  return models;
};

/**
 * Initialize database connection and load models
 * @param {Object} options - Initialization options
 * @returns {Promise<Object>} Database instance and models
 */
const initDatabase = async (options = {}) => {
  const { sync = false, force = false, alter = false, modelsPath } = options;

  try {
    // Create Sequelize instance
    sequelize = createSequelizeInstance();
    
    // Test connection
    await testConnection();
    
    // Load models
    const models = loadModels(modelsPath);
    
    // Sync database if requested
    if (sync) {
      const syncOptions = { force, alter };
      logger.info('Synchronizing database', syncOptions);
      
      await sequelize.sync(syncOptions);
      logger.info('Database synchronized successfully');
    }

    return { sequelize, models };
  } catch (error) {
    logger.error('Database initialization failed', error);
    throw error;
  }
};

/**
 * Close database connection
 * @returns {Promise<void>}
 */
const closeDatabase = async () => {
  if (sequelize && isConnected) {
    try {
      await sequelize.close();
      sequelize = null;
      isConnected = false;
      logger.info('Database connection closed');
    } catch (error) {
      logger.error('Error closing database connection', error);
      throw error;
    }
  }
};

/**
 * Execute a database transaction
 * @param {Function} callback - Transaction callback function
 * @param {Object} options - Transaction options
 * @returns {Promise<*>} Transaction result
 */
const executeTransaction = async (callback, options = {}) => {
  if (!sequelize) {
    throw new Error('Database not initialized');
  }

  try {
    return await sequelize.transaction(options, callback);
  } catch (error) {
    logger.error('Transaction failed', error);
    throw error;
  }
};

/**
 * Execute raw SQL query
 * @param {string} query - SQL query
 * @param {Object} options - Query options
 * @returns {Promise<*>} Query result
 */
const executeQuery = async (query, options = {}) => {
  if (!sequelize) {
    throw new Error('Database not initialized');
  }

  try {
    const [results, metadata] = await sequelize.query(query, {
      type: Sequelize.QueryTypes.SELECT,
      ...options
    });
    
    logger.debug('Query executed', { 
      query: query.substring(0, 100) + (query.length > 100 ? '...' : ''),
      resultCount: Array.isArray(results) ? results.length : 1
    });
    
    return results;
  } catch (error) {
    logger.error('Query execution failed', { query, error: error.message });
    throw error;
  }
};

/**
 * Get database health status
 * @returns {Promise<Object>} Health status
 */
const getHealthStatus = async () => {
  try {
    if (!sequelize) {
      return {
        status: 'disconnected',
        message: 'Database not initialized'
      };
    }

    await sequelize.authenticate();
    
    // Get connection pool status
    const pool = sequelize.connectionManager.pool;
    const poolStatus = {
      size: pool.size,
      available: pool.available,
      using: pool.using,
      waiting: pool.waiting
    };

    return {
      status: 'healthy',
      message: 'Database connection is healthy',
      connection: {
        dialect: sequelize.getDialect(),
        database: sequelize.getDatabaseName(),
        host: sequelize.config.host,
        port: sequelize.config.port
      },
      pool: poolStatus
    };
  } catch (error) {
    logger.error('Database health check failed', error);
    return {
      status: 'unhealthy',
      message: error.message,
      error: error.name
    };
  }
};

/**
 * Database utility functions
 */
const dbUtils = {
  /**
   * Check if a table exists
   */
  async tableExists(tableName) {
    try {
      const queryInterface = sequelize.getQueryInterface();
      const tables = await queryInterface.showAllTables();
      return tables.includes(tableName);
    } catch (error) {
      logger.error('Error checking table existence', { tableName, error });
      return false;
    }
  },

  /**
   * Get database version
   */
  async getDatabaseVersion() {
    try {
      const result = await sequelize.query('SELECT version()', {
        type: Sequelize.QueryTypes.SELECT
      });
      return result[0]?.version || 'Unknown';
    } catch (error) {
      logger.error('Error getting database version', error);
      return 'Unknown';
    }
  },

  /**
   * Get table row count
   */
  async getTableRowCount(tableName) {
    try {
      const result = await sequelize.query(
        `SELECT COUNT(*) as count FROM ${tableName}`,
        { type: Sequelize.QueryTypes.SELECT }
      );
      return parseInt(result[0]?.count || 0);
    } catch (error) {
      logger.error('Error getting table row count', { tableName, error });
      return 0;
    }
  },

  /**
   * Backup database (PostgreSQL only)
   */
  async createBackup(backupPath) {
    if (sequelize.getDialect() !== 'postgres') {
      throw new Error('Backup is only supported for PostgreSQL');
    }

    const { spawn } = require('child_process');
    const dbConfig = config.database;
    
    return new Promise((resolve, reject) => {
      const pgDump = spawn('pg_dump', [
        '-h', dbConfig.host,
        '-p', dbConfig.port,
        '-U', dbConfig.username,
        '-d', dbConfig.database,
        '-f', backupPath,
        '--verbose'
      ], {
        env: { ...process.env, PGPASSWORD: dbConfig.password }
      });

      pgDump.on('close', (code) => {
        if (code === 0) {
          logger.info('Database backup created successfully', { path: backupPath });
          resolve(backupPath);
        } else {
          const error = new Error(`pg_dump exited with code ${code}`);
          logger.error('Database backup failed', error);
          reject(error);
        }
      });

      pgDump.on('error', (error) => {
        logger.error('Database backup error', error);
        reject(error);
      });
    });
  }
};

module.exports = {
  initDatabase,
  closeDatabase,
  testConnection,
  executeTransaction,
  executeQuery,
  getHealthStatus,
  loadModels,
  dbUtils,
  get sequelize() { return sequelize; },
  get isConnected() { return isConnected; }
};