-- ============================================================================
-- Final Year Project Selection Portal - MySQL Workbench Compatible Schema
-- Database: final_year_project_portal
-- Engine: InnoDB | Charset: utf8mb4 | Collation: utf8mb4_unicode_ci
-- Timestamps are stored in UTC (application sets session time_zone = '+00:00')
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `final_year_project_portal`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `final_year_project_portal`;

-- ----------------------------------------------------------------------------
-- 1. Administrators Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `admins` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(64) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admins_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Project Domains Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `domains` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `description` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_domains_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Projects Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `projects` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `project_code` VARCHAR(20) NOT NULL,
  `domain_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `abstract` TEXT NOT NULL,
  `status` ENUM('AVAILABLE', 'LOCKED') NOT NULL DEFAULT 'AVAILABLE',
  `selected_by` VARCHAR(150) NULL DEFAULT NULL,
  `selected_roll_number` VARCHAR(64) NULL DEFAULT NULL,
  `selected_department` VARCHAR(32) NULL DEFAULT NULL,
  `selected_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_projects_project_code` (`project_code`),
  UNIQUE KEY `uq_projects_domain_title` (`domain_id`, `title`),
  KEY `idx_projects_domain_id` (`domain_id`),
  KEY `idx_projects_status` (`status`),
  KEY `idx_projects_selected_at` (`selected_at`),
  KEY `idx_projects_selected_roll_number` (`selected_roll_number`),
  CONSTRAINT `fk_projects_domain`
    FOREIGN KEY (`domain_id`) REFERENCES `domains` (`id`)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Selection History Audit Log Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `selection_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `project_id` INT UNSIGNED NOT NULL,
  `student_name` VARCHAR(150) NOT NULL,
  `roll_number` VARCHAR(64) NULL DEFAULT NULL,
  `department` VARCHAR(32) NULL DEFAULT NULL,
  `action` ENUM('SELECTED', 'UNLOCKED', 'NAME_UPDATED') NOT NULL,
  `performed_by` VARCHAR(150) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_selection_history_project_id` (`project_id`),
  KEY `idx_selection_history_created_at` (`created_at`),
  KEY `idx_selection_history_action` (`action`),
  CONSTRAINT `fk_selection_history_project`
    FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Express MySQL Session Storage Table (express-mysql-session)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sessions` (
  `session_id` VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  `expires` INT UNSIGNED NOT NULL,
  `data` MEDIUMTEXT COLLATE utf8mb4_bin,
  PRIMARY KEY (`session_id`),
  KEY `idx_sessions_expires` (`expires`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
