-- ============================================================================
-- Migration 001: Add student roll number and department columns
-- Safe & additive migration: preserves all existing data.
-- Run in MySQL Workbench with an administrative user (e.g. root).
-- ============================================================================

USE `final_year_project_portal`;

ALTER TABLE `projects`
  ADD COLUMN `selected_roll_number` VARCHAR(64) NULL DEFAULT NULL AFTER `selected_by`,
  ADD COLUMN `selected_department` VARCHAR(32) NULL DEFAULT NULL AFTER `selected_roll_number`,
  ADD INDEX `idx_projects_selected_roll_number` (`selected_roll_number`);

ALTER TABLE `selection_history`
  ADD COLUMN `roll_number` VARCHAR(64) NULL DEFAULT NULL AFTER `student_name`,
  ADD COLUMN `department` VARCHAR(32) NULL DEFAULT NULL AFTER `roll_number`;
