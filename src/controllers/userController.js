const Joi = require('joi');
const httpStatus = require('http-status');
const { v4: uuidv4 } = require('uuid');
const { createChildLogger } = require('../utils/logger');
const { cacheOperations } = require('../utils/cache');

const logger = createChildLogger({ module: 'userController' });

// Mock user data - in real app, this would be database operations
let users = [
  {
    id: uuidv4(),
    email: 'admin@example.com',
    name: 'Admin User',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: uuidv4(),
    email: 'user@example.com',
    name: 'Regular User',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

/**
 * Validation schemas
 */
const userSchema = Joi.object({
  email: Joi.string().email().required(),
  name: Joi.string().min(2).max(100).required()
});

const updateUserSchema = Joi.object({
  email: Joi.string().email(),
  name: Joi.string().min(2).max(100)
}).min(1);

const querySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().allow('').optional()
});

/**
 * Helper function to validate request data
 * @param {Object} data - Data to validate
 * @param {Object} schema - Joi schema
 * @returns {Object} Validation result
 */
const validateData = (data, schema) => {
  const { error, value } = schema.validate(data);
  if (error) {
    throw {
      name: 'ValidationError',
      message: error.details[0].message,
      status: httpStatus.BAD_REQUEST
    };
  }
  return value;
};

/**
 * Helper function to find user by ID
 * @param {string} id - User ID
 * @returns {Object|null} User object or null
 */
const findUserById = (id) => {
  return users.find(user => user.id === id) || null;
};

/**
 * Helper function to find user by email
 * @param {string} email - User email
 * @returns {Object|null} User object or null
 */
const findUserByEmail = (email) => {
  return users.find(user => user.email === email) || null;
};

/**
 * Helper function to filter users based on search term
 * @param {string} search - Search term
 * @returns {Array} Filtered users
 */
const filterUsers = (search) => {
  if (!search) return users;
  
  const searchTerm = search.toLowerCase();
  return users.filter(user =>
    user.name.toLowerCase().includes(searchTerm) ||
    user.email.toLowerCase().includes(searchTerm)
  );
};

/**
 * Get all users with pagination and search
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const getUsers = async (req, res) => {
  try {
    const query = validateData(req.query, querySchema);
    const { page, limit, search } = query;

    logger.info('Getting users', { query, ip: req.ip });

    // Create cache key
    const cacheKey = `users:${page}:${limit}:${search || 'all'}`;

    // Try to get from cache
    const cachedResult = await cacheOperations.get(cacheKey);
    if (cachedResult) {
      logger.debug('Returning cached users', { cacheKey });
      return res.json(cachedResult);
    }

    // Filter users
    const filteredUsers = filterUsers(search);
    
    // Calculate pagination
    const total = filteredUsers.length;
    const pages = Math.ceil(total / limit);
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    
    const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

    const result = {
      users: paginatedUsers,
      pagination: {
        page,
        limit,
        total,
        pages
      }
    };

    // Cache the result for 5 minutes
    await cacheOperations.set(cacheKey, result, 300);

    logger.info('Users retrieved successfully', { 
      count: paginatedUsers.length, 
      total, 
      page 
    });

    res.json(result);
  } catch (error) {
    logger.error('Error getting users', { error: error.message, stack: error.stack });
    
    if (error.name === 'ValidationError') {
      return res.status(error.status).json({
        error: 'Validation Error',
        message: error.message
      });
    }

    res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      error: 'Internal Server Error',
      message: 'Failed to retrieve users'
    });
  }
};

/**
 * Create a new user
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const createUser = async (req, res) => {
  try {
    const userData = validateData(req.body, userSchema);
    const { email, name } = userData;

    logger.info('Creating user', { email, name, ip: req.ip });

    // Check if user already exists
    const existingUser = findUserByEmail(email);
    if (existingUser) {
      logger.warn('User creation failed - email already exists', { email });
      return res.status(httpStatus.CONFLICT).json({
        error: 'Conflict',
        message: 'User with this email already exists'
      });
    }

    // Create new user
    const newUser = {
      id: uuidv4(),
      email,
      name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    users.push(newUser);

    // Clear users cache
    const cacheKeys = await cacheOperations.keys('users:*');
    if (cacheKeys.length > 0) {
      await Promise.all(cacheKeys.map(key => cacheOperations.del(key)));
    }

    logger.info('User created successfully', { id: newUser.id, email });

    res.status(httpStatus.CREATED).json(newUser);
  } catch (error) {
    logger.error('Error creating user', { error: error.message, stack: error.stack });
    
    if (error.name === 'ValidationError') {
      return res.status(error.status).json({
        error: 'Validation Error',
        message: error.message
      });
    }

    res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      error: 'Internal Server Error',
      message: 'Failed to create user'
    });
  }
};

/**
 * Get user by ID
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;

    logger.info('Getting user by ID', { id, ip: req.ip });

    // Try to get from cache first
    const cacheKey = `user:${id}`;
    const cachedUser = await cacheOperations.get(cacheKey);
    if (cachedUser) {
      logger.debug('Returning cached user', { id });
      return res.json(cachedUser);
    }

    const user = findUserById(id);
    if (!user) {
      logger.warn('User not found', { id });
      return res.status(httpStatus.NOT_FOUND).json({
        error: 'Not Found',
        message: 'User not found'
      });
    }

    // Cache the user for 10 minutes
    await cacheOperations.set(cacheKey, user, 600);

    logger.info('User retrieved successfully', { id });

    res.json(user);
  } catch (error) {
    logger.error('Error getting user by ID', { 
      id: req.params.id, 
      error: error.message, 
      stack: error.stack 
    });

    res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      error: 'Internal Server Error',
      message: 'Failed to retrieve user'
    });
  }
};

/**
 * Update user by ID
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = validateData(req.body, updateUserSchema);

    logger.info('Updating user', { id, updateData, ip: req.ip });

    const userIndex = users.findIndex(user => user.id === id);
    if (userIndex === -1) {
      logger.warn('User not found for update', { id });
      return res.status(httpStatus.NOT_FOUND).json({
        error: 'Not Found',
        message: 'User not found'
      });
    }

    // Check if email is being updated and already exists
    if (updateData.email) {
      const existingUser = findUserByEmail(updateData.email);
      if (existingUser && existingUser.id !== id) {
        logger.warn('User update failed - email already exists', { 
          id, 
          email: updateData.email 
        });
        return res.status(httpStatus.CONFLICT).json({
          error: 'Conflict',
          message: 'User with this email already exists'
        });
      }
    }

    // Update user
    const updatedUser = {
      ...users[userIndex],
      ...updateData,
      updatedAt: new Date().toISOString()
    };

    users[userIndex] = updatedUser;

    // Clear relevant caches
    await cacheOperations.del(`user:${id}`);
    const cacheKeys = await cacheOperations.keys('users:*');
    if (cacheKeys.length > 0) {
      await Promise.all(cacheKeys.map(key => cacheOperations.del(key)));
    }

    logger.info('User updated successfully', { id });

    res.json(updatedUser);
  } catch (error) {
    logger.error('Error updating user', { 
      id: req.params.id, 
      error: error.message, 
      stack: error.stack 
    });
    
    if (error.name === 'ValidationError') {
      return res.status(error.status).json({
        error: 'Validation Error',
        message: error.message
      });
    }

    res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      error: 'Internal Server Error',
      message: 'Failed to update user'
    });
  }
};

/**
 * Delete user by ID
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    logger.info('Deleting user', { id, ip: req.ip });

    const userIndex = users.findIndex(user => user.id === id);
    if (userIndex === -1) {
      logger.warn('User not found for deletion', { id });
      return res.status(httpStatus.NOT_FOUND).json({
        error: 'Not Found',
        message: 'User not found'
      });
    }

    // Remove user
    users.splice(userIndex, 1);

    // Clear relevant caches
    await cacheOperations.del(`user:${id}`);
    const cacheKeys = await cacheOperations.keys('users:*');
    if (cacheKeys.length > 0) {
      await Promise.all(cacheKeys.map(key => cacheOperations.del(key)));
    }

    logger.info('User deleted successfully', { id });

    res.status(httpStatus.NO_CONTENT).send();
  } catch (error) {
    logger.error('Error deleting user', { 
      id: req.params.id, 
      error: error.message, 
      stack: error.stack 
    });

    res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      error: 'Internal Server Error',
      message: 'Failed to delete user'
    });
  }
};

module.exports = {
  getUsers,
  createUser,
  getUserById,
  updateUser,
  deleteUser
};