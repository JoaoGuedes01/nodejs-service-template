const dotenv = require('dotenv');
const Joi = require('joi');
const path = require('path');

// Load environment variables from .env file
dotenv.config();

/**
 * Environment variable schema validation
 */
const envSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  
  PORT: Joi.number()
    .port()
    .default(3000),
  
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly')
    .default('info'),
  
  // Database configuration
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().port().default(5432),
  DB_NAME: Joi.string().default('nodejs_service'),
  DB_USER: Joi.string().default('postgres'),
  DB_PASSWORD: Joi.string().allow('').default(''),
  DB_DIALECT: Joi.string()
    .valid('postgres', 'mysql', 'mariadb', 'sqlite', 'mssql')
    .default('postgres'),
  DB_SSL: Joi.boolean().default(false),
  DB_POOL_MIN: Joi.number().integer().min(0).default(0),
  DB_POOL_MAX: Joi.number().integer().min(1).default(5),
  DB_POOL_ACQUIRE: Joi.number().integer().min(1000).default(30000),
  DB_POOL_IDLE: Joi.number().integer().min(1000).default(10000),
  
  // Redis configuration
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().port().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').default(''),
  REDIS_DB: Joi.number().integer().min(0).max(15).default(0),
  REDIS_KEY_PREFIX: Joi.string().default('nodejs_service:'),
  REDIS_TTL_DEFAULT: Joi.number().integer().min(1).default(3600), // 1 hour
  
  // API configuration
  API_PREFIX: Joi.string().default('/api/v1'),
  API_RATE_LIMIT_WINDOW: Joi.number().integer().min(1000).default(900000), // 15 minutes
  API_RATE_LIMIT_MAX: Joi.number().integer().min(1).default(100),
  
  // HTTP Client configuration
  HTTP_TIMEOUT: Joi.number().integer().min(1000).default(30000), // 30 seconds
  HTTP_RETRY_ATTEMPTS: Joi.number().integer().min(0).default(3),
  HTTP_RETRY_DELAY: Joi.number().integer().min(100).default(1000), // 1 second
  HTTP_RATE_LIMIT_MAX: Joi.number().integer().min(1).default(10),
  HTTP_RATE_LIMIT_INTERVAL: Joi.number().integer().min(1000).default(1000), // 1 second
  
  // Security
  CORS_ORIGIN: Joi.string().default('*'),
  HELMET_ENABLED: Joi.boolean().default(true),
  
  // Swagger
  SWAGGER_ENABLED: Joi.boolean().default(true),
  SWAGGER_TITLE: Joi.string().default('Node.js Service Template API'),
  SWAGGER_DESCRIPTION: Joi.string().default('A complete Node.js service template with best practices'),
  SWAGGER_VERSION: Joi.string().default('1.0.0'),
  
  // Health check
  HEALTH_CHECK_ENABLED: Joi.boolean().default(true),
  HEALTH_CHECK_PATH: Joi.string().default('/health')
}).unknown(true);

/**
 * Validate and extract environment variables
 */
const validateEnv = () => {
  const { error, value: envVars } = envSchema.validate(process.env);
  
  if (error) {
    throw new Error(`Config validation error: ${error.message}`);
  }
  
  return envVars;
};

// Validate environment variables
const env = validateEnv();

/**
 * Application configuration object
 */
const config = {
  NODE_ENV: env.NODE_ENV,
  PORT: env.PORT,
  LOG_LEVEL: env.LOG_LEVEL,
  
  // Database configuration
  database: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    dialect: env.DB_DIALECT,
    ssl: env.DB_SSL,
    pool: {
      min: env.DB_POOL_MIN,
      max: env.DB_POOL_MAX,
      acquire: env.DB_POOL_ACQUIRE,
      idle: env.DB_POOL_IDLE
    },
    logging: env.NODE_ENV === 'development' ? console.log : false,
    define: {
      timestamps: true,
      underscored: true,
      freezeTableName: true
    }
  },
  
  // Redis configuration
  redis: {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    db: env.REDIS_DB,
    keyPrefix: env.REDIS_KEY_PREFIX,
    defaultTTL: env.REDIS_TTL_DEFAULT,
    retryDelayOnFailover: 100,
    retryDelayOnClusterDown: 300,
    retryDelayOnFailoverAttempts: 3,
    maxRetriesPerRequest: 3
  },
  
  // API configuration
  api: {
    prefix: env.API_PREFIX,
    rateLimit: {
      windowMs: env.API_RATE_LIMIT_WINDOW,
      max: env.API_RATE_LIMIT_MAX,
      message: {
        error: 'Too many requests',
        message: 'Rate limit exceeded, please try again later'
      }
    }
  },
  
  // HTTP Client configuration
  httpClient: {
    timeout: env.HTTP_TIMEOUT,
    retry: {
      retries: env.HTTP_RETRY_ATTEMPTS,
      retryDelay: env.HTTP_RETRY_DELAY,
      retryCondition: (error) => {
        // Retry on network errors or 5xx status codes
        return !error.response || (error.response.status >= 500 && error.response.status <= 599);
      }
    },
    rateLimit: {
      maxConcurrent: env.HTTP_RATE_LIMIT_MAX,
      interval: env.HTTP_RATE_LIMIT_INTERVAL
    }
  },
  
  // Security configuration
  security: {
    cors: {
      origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(','),
      credentials: true,
      optionsSuccessStatus: 200
    },
    helmet: {
      enabled: env.HELMET_ENABLED
    }
  },
  
  // Swagger configuration
  swagger: {
    enabled: env.SWAGGER_ENABLED,
    title: env.SWAGGER_TITLE,
    description: env.SWAGGER_DESCRIPTION,
    version: env.SWAGGER_VERSION,
    path: '/api-docs'
  },
  
  // Health check configuration
  healthCheck: {
    enabled: env.HEALTH_CHECK_ENABLED,
    path: env.HEALTH_CHECK_PATH
  }
};

/**
 * Get configuration value by key path
 * @param {string} keyPath - Dot notation path to config value
 * @param {*} defaultValue - Default value if key not found
 * @returns {*} Configuration value
 */
const get = (keyPath, defaultValue = undefined) => {
  const keys = keyPath.split('.');
  let value = config;
  
  for (const key of keys) {
    if (value && typeof value === 'object' && key in value) {
      value = value[key];
    } else {
      return defaultValue;
    }
  }
  
  return value;
};

/**
 * Check if application is in development mode
 * @returns {boolean}
 */
const isDevelopment = () => config.NODE_ENV === 'development';

/**
 * Check if application is in production mode
 * @returns {boolean}
 */
const isProduction = () => config.NODE_ENV === 'production';

/**
 * Check if application is in test mode
 * @returns {boolean}
 */
const isTest = () => config.NODE_ENV === 'test';

module.exports = {
  ...config,
  get,
  isDevelopment,
  isProduction,
  isTest
};