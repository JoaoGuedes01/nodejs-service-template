const { DataTypes } = require('sequelize');

/**
 * User model definition
 * @param {Object} sequelize - Sequelize instance
 * @param {Object} DataTypes - Sequelize data types
 * @returns {Object} User model
 */
module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define('User', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
      validate: {
        isEmail: {
          msg: 'Must be a valid email address'
        },
        notEmpty: {
          msg: 'Email cannot be empty'
        }
      }
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: {
        notEmpty: {
          msg: 'Name cannot be empty'
        },
        len: {
          args: [2, 100],
          msg: 'Name must be between 2 and 100 characters'
        }
      }
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
      allowNull: false
    },
    lastLoginAt: {
      type: DataTypes.DATE,
      allowNull: true
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: true,
      defaultValue: {}
    }
  }, {
    tableName: 'users',
    timestamps: true,
    underscored: true,
    indexes: [
      {
        unique: true,
        fields: ['email']
      },
      {
        fields: ['is_active']
      },
      {
        fields: ['created_at']
      }
    ],
    hooks: {
      beforeValidate: (user, options) => {
        // Trim whitespace from string fields
        if (user.name) {
          user.name = user.name.trim();
        }
        if (user.email) {
          user.email = user.email.trim().toLowerCase();
        }
      },
      afterCreate: (user, options) => {
        // Log user creation
        const logger = require('../utils/logger');
        logger.info('User created', {
          userId: user.id,
          email: user.email,
          name: user.name
        });
      },
      afterUpdate: (user, options) => {
        // Log user update
        const logger = require('../utils/logger');
        logger.info('User updated', {
          userId: user.id,
          email: user.email,
          changes: options.fields
        });
      },
      afterDestroy: (user, options) => {
        // Log user deletion
        const logger = require('../utils/logger');
        logger.info('User deleted', {
          userId: user.id,
          email: user.email
        });
      }
    }
  });

  /**
   * Define model associations
   * @param {Object} models - All models
   */
  User.associate = (models) => {
    // Example associations - uncomment and modify as needed
    
    // User has many posts
    // User.hasMany(models.Post, {
    //   foreignKey: 'userId',
    //   as: 'posts'
    // });

    // User belongs to many roles through user_roles
    // User.belongsToMany(models.Role, {
    //   through: 'user_roles',
    //   foreignKey: 'userId',
    //   otherKey: 'roleId',
    //   as: 'roles'
    // });
  };

  /**
   * Instance methods
   */

  /**
   * Get user's full name
   * @returns {string} Full name
   */
  User.prototype.getFullName = function() {
    return this.name;
  };

  /**
   * Check if user is active
   * @returns {boolean} Active status
   */
  User.prototype.isUserActive = function() {
    return this.isActive;
  };

  /**
   * Update last login timestamp
   * @returns {Promise<User>} Updated user instance
   */
  User.prototype.updateLastLogin = async function() {
    this.lastLoginAt = new Date();
    return await this.save();
  };

  /**
   * Get user profile data (without sensitive information)
   * @returns {Object} User profile
   */
  User.prototype.getProfile = function() {
    return {
      id: this.id,
      email: this.email,
      name: this.name,
      isActive: this.isActive,
      lastLoginAt: this.lastLoginAt,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  };

  /**
   * Class methods
   */

  /**
   * Find user by email
   * @param {string} email - User email
   * @returns {Promise<User|null>} User instance or null
   */
  User.findByEmail = async function(email) {
    return await this.findOne({
      where: {
        email: email.toLowerCase()
      }
    });
  };

  /**
   * Find active users
   * @param {Object} options - Query options
   * @returns {Promise<Array>} Array of active users
   */
  User.findActiveUsers = async function(options = {}) {
    return await this.findAll({
      where: {
        isActive: true
      },
      ...options
    });
  };

  /**
   * Search users by name or email
   * @param {string} searchTerm - Search term
   * @param {Object} options - Query options
   * @returns {Promise<Array>} Array of matching users
   */
  User.searchUsers = async function(searchTerm, options = {}) {
    const { Op } = require('sequelize');
    
    return await this.findAll({
      where: {
        [Op.or]: [
          {
            name: {
              [Op.iLike]: `%${searchTerm}%`
            }
          },
          {
            email: {
              [Op.iLike]: `%${searchTerm}%`
            }
          }
        ]
      },
      ...options
    });
  };

  /**
   * Get users with pagination
   * @param {Object} params - Pagination parameters
   * @returns {Promise<Object>} Paginated results
   */
  User.getPaginated = async function({
    page = 1,
    limit = 10,
    search = '',
    orderBy = 'createdAt',
    orderDirection = 'DESC'
  } = {}) {
    const { Op } = require('sequelize');
    
    const offset = (page - 1) * limit;
    const where = {};

    // Add search condition
    if (search) {
      where[Op.or] = [
        {
          name: {
            [Op.iLike]: `%${search}%`
          }
        },
        {
          email: {
            [Op.iLike]: `%${search}%`
          }
        }
      ];
    }

    const { count, rows } = await this.findAndCountAll({
      where,
      limit,
      offset,
      order: [[orderBy, orderDirection]],
      distinct: true
    });

    return {
      users: rows,
      pagination: {
        page,
        limit,
        total: count,
        pages: Math.ceil(count / limit)
      }
    };
  };

  /**
   * Bulk create users with validation
   * @param {Array} usersData - Array of user data
   * @param {Object} options - Bulk create options
   * @returns {Promise<Array>} Created users
   */
  User.bulkCreateUsers = async function(usersData, options = {}) {
    const logger = require('../utils/logger');
    
    try {
      const users = await this.bulkCreate(usersData, {
        validate: true,
        individualHooks: true,
        ...options
      });
      
      logger.info('Bulk user creation successful', {
        count: users.length
      });
      
      return users;
    } catch (error) {
      logger.error('Bulk user creation failed', {
        error: error.message,
        userCount: usersData.length
      });
      throw error;
    }
  };

  return User;
};