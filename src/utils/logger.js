const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');
const config = require('../config');

/**
 * Custom log format for structured logging
 */
const customFormat = winston.format.combine(
  winston.format.timestamp({
    format: 'YYYY-MM-DD HH:mm:ss'
  }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let msg = `${timestamp} [${level.toUpperCase()}]: ${message}`;
    
    // Add metadata if present
    if (Object.keys(meta).length > 0) {
      msg += ` ${JSON.stringify(meta)}`;
    }
    
    return msg;
  })
);

/**
 * JSON format for production environments
 */
const jsonFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

/**
 * Create logger transports based on environment
 */
const createTransports = () => {
  const transports = [];

  // Console transport
  transports.push(
    new winston.transports.Console({
      level: config.LOG_LEVEL,
      format: config.NODE_ENV === 'production' ? jsonFormat : customFormat,
      handleExceptions: true,
      handleRejections: true
    })
  );

  // File transport for production
  if (config.NODE_ENV === 'production') {
    // Daily rotate file for general logs
    transports.push(
      new DailyRotateFile({
        filename: 'logs/application-%DATE%.log',
        datePattern: 'YYYY-MM-DD',
        maxSize: '20m',
        maxFiles: '14d',
        level: config.LOG_LEVEL,
        format: jsonFormat,
        handleExceptions: true,
        handleRejections: true
      })
    );

    // Error-only log file
    transports.push(
      new DailyRotateFile({
        filename: 'logs/error-%DATE%.log',
        datePattern: 'YYYY-MM-DD',
        maxSize: '20m',
        maxFiles: '30d',
        level: 'error',
        format: jsonFormat
      })
    );
  }

  return transports;
};

/**
 * Create and configure Winston logger
 */
const createLogger = () => {
  const logger = winston.createLogger({
    level: config.LOG_LEVEL,
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.errors({ stack: true })
    ),
    transports: createTransports(),
    exitOnError: false
  });

  return logger;
};

// Create the main logger instance
const logger = createLogger();

/**
 * Log an info message
 * @param {string} message - The message to log
 * @param {Object} meta - Additional metadata
 */
const info = (message, meta = {}) => {
  logger.info(message, meta);
};

/**
 * Log an error message
 * @param {string} message - The message to log
 * @param {Error|Object} error - Error object or additional metadata
 */
const error = (message, error = {}) => {
  if (error instanceof Error) {
    logger.error(message, { error: error.message, stack: error.stack });
  } else {
    logger.error(message, error);
  }
};

/**
 * Log a warning message
 * @param {string} message - The message to log
 * @param {Object} meta - Additional metadata
 */
const warn = (message, meta = {}) => {
  logger.warn(message, meta);
};

/**
 * Log a debug message
 * @param {string} message - The message to log
 * @param {Object} meta - Additional metadata
 */
const debug = (message, meta = {}) => {
  logger.debug(message, meta);
};

/**
 * Create a child logger with default metadata
 * @param {Object} defaultMeta - Default metadata to include in all logs
 * @returns {Object} Child logger instance
 */
const createChildLogger = (defaultMeta = {}) => {
  const childLogger = logger.child(defaultMeta);
  
  return {
    info: (message, meta = {}) => childLogger.info(message, meta),
    error: (message, error = {}) => {
      if (error instanceof Error) {
        childLogger.error(message, { error: error.message, stack: error.stack });
      } else {
        childLogger.error(message, error);
      }
    },
    warn: (message, meta = {}) => childLogger.warn(message, meta),
    debug: (message, meta = {}) => childLogger.debug(message, meta)
  };
};

/**
 * Express middleware for logging HTTP requests
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const httpLogger = (req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    const logData = {
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
      userAgent: req.get('User-Agent'),
      ip: req.ip
    };
    
    if (res.statusCode >= 400) {
      error('HTTP Request Error', logData);
    } else {
      info('HTTP Request', logData);
    }
  });
  
  next();
};

module.exports = {
  logger,
  info,
  error,
  warn,
  debug,
  createChildLogger,
  httpLogger
};