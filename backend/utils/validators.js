/**
 * Parse and validate a positive integer ID parameter.
 */
function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Normalize whitespace inside a single-line text field.
 */
function normalizeSingleLine(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
}

/**
 * Validate a student's full name for project reservation or correction.
 */
function validateStudentName(rawName) {
  const name = normalizeSingleLine(rawName);
  if (!name) {
    return { valid: false, error: 'Student full name is required.' };
  }
  if (name.length < 2) {
    return { valid: false, error: 'Student name must be at least 2 characters long.' };
  }
  if (name.length > 150) {
    return { valid: false, error: 'Student name must not exceed 150 characters.' };
  }
  // Allow Unicode letters, spaces, dots, hyphens, and apostrophes
  if (!/^[\p{L}][\p{L}\s.'-]*$/u.test(name)) {
    return {
      valid: false,
      error: 'Student name may only contain letters, spaces, periods, hyphens, and apostrophes.'
    };
  }
  return { valid: true, value: name };
}

/**
 * Validate a student's roll number (stored as trimmed text).
 */
function validateRollNumber(rawRollNumber) {
  const rollNumber = normalizeSingleLine(rawRollNumber);
  if (!rollNumber) {
    return { valid: false, error: 'Roll number is required.' };
  }
  if (rollNumber.length < 2) {
    return { valid: false, error: 'Roll number must be at least 2 characters long.' };
  }
  if (rollNumber.length > 64) {
    return { valid: false, error: 'Roll number must not exceed 64 characters.' };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9\s/_.-]*$/.test(rollNumber)) {
    return {
      valid: false,
      error: 'Roll number must start with a letter or number and contain only letters, numbers, spaces, /, _, ., or -.'
    };
  }
  return { valid: true, value: rollNumber };
}

/**
 * Validate a manually entered student department (VARCHAR(32) in MySQL).
 */
function validateDepartment(rawDepartment) {
  const department = normalizeSingleLine(rawDepartment);
  if (!department) {
    return { valid: false, error: 'Department is required.' };
  }
  if (department.length < 2) {
    return { valid: false, error: 'Department must be at least 2 characters long.' };
  }
  if (department.length > 32) {
    return { valid: false, error: 'Department must not exceed 32 characters.' };
  }
  if (!/^(?=.*\p{L})[\p{L}0-9][\p{L}0-9\s.&/()-]*$/u.test(department)) {
    return {
      valid: false,
      error:
        'Department must start with a letter or number and contain only letters, numbers, spaces, ., &, /, (), or -.'
    };
  }

  return { valid: true, value: department };
}

/**
 * Validate complete student selection payload (name, roll number, department).
 */
function validateStudentSelectionInput(body) {
  const nameValidation = validateStudentName(body?.studentName);
  if (!nameValidation.valid) {
    return nameValidation;
  }

  const rollValidation = validateRollNumber(body?.rollNumber);
  if (!rollValidation.valid) {
    return rollValidation;
  }

  const departmentValidation = validateDepartment(body?.department);
  if (!departmentValidation.valid) {
    return departmentValidation;
  }

  return {
    valid: true,
    value: {
      studentName: nameValidation.value,
      rollNumber: rollValidation.value,
      department: departmentValidation.value
    }
  };
}

/**
 * Validate domain creation/update input.
 */
function validateDomainInput(body) {
  const name = normalizeSingleLine(body?.name);
  const rawDescription = typeof body?.description === 'string' ? body.description.trim() : '';

  if (!name) {
    return { valid: false, error: 'Domain name is required.' };
  }
  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: 'Domain name must be between 2 and 120 characters.' };
  }
  if (rawDescription.length > 1000) {
    return { valid: false, error: 'Domain description must not exceed 1000 characters.' };
  }

  return {
    valid: true,
    value: {
      name,
      description: rawDescription || null
    }
  };
}

/**
 * Validate project creation/update input.
 */
function validateProjectInput(body) {
  const domainId = parsePositiveInt(String(body?.domainId ?? ''));
  const title = normalizeSingleLine(body?.title);
  const abstract = typeof body?.abstract === 'string' ? body.abstract.trim() : '';

  if (!domainId) {
    return { valid: false, error: 'Please select a valid domain.' };
  }
  if (!title) {
    return { valid: false, error: 'Project title is required.' };
  }
  if (title.length < 3 || title.length > 255) {
    return { valid: false, error: 'Project title must be between 3 and 255 characters.' };
  }
  if (!abstract) {
    return { valid: false, error: 'Project abstract is required.' };
  }
  if (abstract.length < 20) {
    return { valid: false, error: 'Project abstract must be at least 20 characters long.' };
  }
  if (abstract.length > 10000) {
    return { valid: false, error: 'Project abstract must not exceed 10,000 characters.' };
  }

  return {
    valid: true,
    value: {
      domainId,
      title,
      abstract
    }
  };
}

/**
 * Validate admin login input.
 */
function validateAdminCredentials(body) {
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!username || !password) {
    return { valid: false, error: 'Username and password are required.' };
  }
  if (username.length > 64 || password.length > 128) {
    return { valid: false, error: 'Invalid credentials format.' };
  }
  return { valid: true, value: { username, password } };
}

module.exports = {
  parsePositiveInt,
  normalizeSingleLine,
  validateStudentName,
  validateRollNumber,
  validateDepartment,
  validateStudentSelectionInput,
  validateDomainInput,
  validateProjectInput,
  validateAdminCredentials
};
