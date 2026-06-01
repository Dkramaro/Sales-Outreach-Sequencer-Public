/**
 * FILE: Sequence and Template Data Operations
 * 
 * PURPOSE:
 * Handles sequence sheet discovery, creation, and template data retrieval.
 * Manages row-based template format where each sequence has its own sheet.
 * 
 * KEY FUNCTIONS:
 * - getAvailableSequences() - Discover sequences by sheet names
 * - getSequenceSheetName() - Get full sheet name from sequence name
 * - createSequenceSheet() - Create new sequence sheet with default templates
 * - getSequenceTemplateForStep() - Get template for specific sequence and step (with execution-scoped caching)
 * - getEmailTemplates() - Get all templates (legacy support)
 * - getTemplateForStep() - Get template for step (legacy support)
 * - updateContactSequence() - Change contact's sequence assignment
 * 
 * DEPENDENCIES:
 * - 01_Config.gs: CONFIG, CONTACT_COLS
 * - 03_Database.gs: logAction
 * - 04_ContactData.gs: getContactByEmail
 * 
 * @version 2.4 - Added execution-scoped template caching for bulk operations
 */

/* ======================== EXECUTION-SCOPED TEMPLATE CACHE ======================== */

/**
 * Execution-scoped template cache.
 * This cache lives only within a single script execution.
 * When the execution ends, the cache is automatically cleared.
 * This ensures fresh templates are always fetched on each new action
 * while avoiding redundant reads within bulk operations.
 */
let _templateCache = {};

/**
 * Gets a template from the execution-scoped cache.
 * @param {string} sequenceName - The sequence name
 * @param {number} stepNumber - The step number
 * @returns {Object|null} Cached template or null if not cached
 */
function getTemplateFromExecutionCache(sequenceName, stepNumber) {
  const cacheKey = sequenceName + "_" + stepNumber;
  if (_templateCache[cacheKey]) {
    console.log("Template cache HIT: " + cacheKey);
    return _templateCache[cacheKey];
  }
  return null;
}

/**
 * Stores a template in the execution-scoped cache.
 * @param {string} sequenceName - The sequence name
 * @param {number} stepNumber - The step number
 * @param {Object} template - The template object to cache
 */
function storeTemplateInExecutionCache(sequenceName, stepNumber, template) {
  const cacheKey = sequenceName + "_" + stepNumber;
  _templateCache[cacheKey] = template;
  console.log("Template cached: " + cacheKey);
}

/* ======================== SEQUENCE DISCOVERY ======================== */

/**
 * Discovers available sequences by looking for sheets named "Sequence-[Name]"
 * @param {Spreadsheet} [existingSpreadsheet] - Optional pre-opened spreadsheet to avoid duplicate openById
 * @returns {string[]} Array of sequence names (without "Sequence-" prefix)
 */
function getAvailableSequences(existingSpreadsheet) {
  if (!existingSpreadsheet) {
    const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
    if (!spreadsheetId) {
      return [];
    }
    existingSpreadsheet = SpreadsheetApp.openById(spreadsheetId);
  }

  try {
    const sheets = existingSpreadsheet.getSheets();
    const sequences = [];

    for (const sheet of sheets) {
      const sheetName = sheet.getName();
      if (sheetName.startsWith("Sequence-")) {
        const sequenceName = sheetName.substring(9); // Remove "Sequence-" prefix
        sequences.push(sequenceName);
      }
    }

    return sequences.sort(); // Return alphabetically sorted
  } catch (error) {
    console.error("Error discovering sequences: " + error);
    return [];
  }
}

/**
 * Gets the full sheet name for a sequence
 * @param {string} sequenceName The sequence name without prefix
 * @returns {string} Full sheet name with "Sequence-" prefix
 */
function getSequenceSheetName(sequenceName) {
  return "Sequence-" + sequenceName;
}

/* ======================== SEQUENCE CREATION ======================== */

/**
 * Creates a new sequence sheet with ROW-BASED structure
 * Includes variables reference column and user instructions
 * @param {string} sequenceName The name of the sequence (without "Sequence-" prefix)
 * @returns {boolean} Success status
 */
function createSequenceSheet(sequenceName) {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) {
    return false;
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const sheetName = getSequenceSheetName(sequenceName);
    
    // Check if sheet already exists
    if (spreadsheet.getSheetByName(sheetName)) {
      console.log("Sequence sheet already exists: " + sheetName);
      return true;
    }

    // Create new sheet
    const sheet = spreadsheet.insertSheet(sheetName);
    
    // Set up headers: Step, Name, Subject, Body, (empty), Variables, Instructions
    const headers = ["Step", "Name", "Subject", "Body", "", "📋 VARIABLES", "📖 INSTRUCTIONS"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    
    // Add default template data for this sequence with variables and instructions
    const defaultTemplates = [
      [
        1, 
        "Introduction Email", 
        `{{company}} and ${sequenceName} Services?`, 
        `Hi {{firstName}},\n\nI'm reaching out about ${sequenceName} opportunities for {{company}}.\n\nWould you be open to a quick chat to explore how we might help?\n\nBest regards,\n{{senderName}}`,
        "",
        "{{firstName}}\n{{lastName}}\n{{email}}\n{{company}}\n{{title}}\n{{industry}}\n{{senderName}}\n{{senderCompany}}\n{{senderTitle}}",
        "⚠️ DO NOT EDIT columns A-D directly unless you know what you're doing!\n\n✅ HOW TO EDIT:\n1. Edit Subject (column C) and Body (column D) only\n2. Use variables from column F by copying them\n3. Keep Step numbers in column A as 1 through 10\n\n❌ DO NOT:\n• Delete or rename this sheet\n• Change column headers\n• Add extra columns between A-D"
      ],
      [
        2, 
        "Quick Follow-up", 
        "", 
        `Hi {{firstName}},\n\nJust a quick follow-up on my previous email about ${sequenceName} for {{company}}.\n\nAny thoughts on this?\n\nBest,\n{{senderName}}`,
        "",
        "",
        "Step 2-10 are REPLY emails.\nThey use 'Re: [Step 1 subject]' automatically.\nLeave the Subject column empty for these steps."
      ],
      [
        3, 
        "Second Follow-up", 
        "", 
        `Hi {{firstName}},\n\nJust following up on my earlier note in case this slipped through.\n\nWould a 15-minute chat make sense to discuss ${sequenceName} opportunities?\n\nBest,\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        4, 
        "Value Proposition", 
        "", 
        `Hi {{firstName}},\n\nI wanted to share what we've accomplished for other companies in ${sequenceName}:\n\n1. [Specific benefit 1]\n2. [Specific benefit 2]\n3. [Specific benefit 3]\n\nWould it be helpful to hear how this might apply to {{company}} specifically?\n\nBest,\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        5, 
        "Final Outreach", 
        "", 
        `Hi {{firstName}},\n\nThis will be my final note unless I hear back.\n\nIf now isn't the right time for ${sequenceName} discussions, I completely understand. Feel free to reach out when it makes more sense.\n\nThanks for considering!\n\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        6, 
        "Re-engagement", 
        "", 
        `Hi {{firstName}},\n\nIt's been a little while since we last connected. Wanted to circle back in case anything has changed on your end.\n\nWould it make sense to revisit ${sequenceName} for {{company}}?\n\nBest,\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        7, 
        "Social Proof", 
        "", 
        `Hi {{firstName}},\n\nQuick update — we've recently helped several companies similar to {{company}} get great results.\n\nHappy to share specifics if you're interested.\n\nBest,\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        8, 
        "New Angle", 
        "", 
        `Hi {{firstName}},\n\nI wanted to try a different approach — is there someone else at {{company}} who might be the right person to discuss ${sequenceName} with?\n\nHappy to be redirected.\n\nBest,\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        9, 
        "Urgency Touch", 
        "", 
        `Hi {{firstName}},\n\nJust a heads up — we have limited availability for new onboarding this quarter.\n\nIf {{company}} is still considering ${sequenceName}, now would be a great time to connect.\n\nBest,\n{{senderName}}`,
        "",
        "",
        ""
      ],
      [
        10, 
        "Final Goodbye", 
        "", 
        `Hi {{firstName}},\n\nI'll close the loop on my end. If ${sequenceName} becomes a priority for {{company}} down the road, don't hesitate to reach out.\n\nWishing you all the best!\n\n{{senderName}}`,
        "",
        "",
        ""
      ]
    ];
    
    // Add the template rows
    sheet.getRange(2, 1, defaultTemplates.length, headers.length).setValues(defaultTemplates);
    
    // Format columns
    sheet.autoResizeColumn(1); // Step column
    sheet.autoResizeColumn(2); // Name column
    sheet.setColumnWidth(3, 300); // Subject column
    sheet.setColumnWidth(4, 500); // Body column (wider for content)
    sheet.setColumnWidth(5, 20);  // Empty separator column
    sheet.setColumnWidth(6, 150); // Variables column
    sheet.setColumnWidth(7, 300); // Instructions column
    
    // Style the variables and instructions columns
    sheet.getRange(1, 6, 1, 2).setBackground("#e8f0fe").setFontColor("#1a73e8"); // Header style
    sheet.getRange(2, 6, defaultTemplates.length, 1).setBackground("#f8f9fa").setFontFamily("Courier New");
    sheet.getRange(2, 7, defaultTemplates.length, 1).setBackground("#fff8e1").setFontStyle("italic");
    
    // Set word wrap for body and instructions
    sheet.getRange(2, 4, defaultTemplates.length, 1).setWrap(true);
    sheet.getRange(2, 7, defaultTemplates.length, 1).setWrap(true);
    
    logAction("Sequence Creation", "Created new sequence sheet: " + sequenceName);
    return true;
    
  } catch (error) {
    console.error("Error creating sequence sheet: " + error);
    logAction("Error", "Failed to create sequence sheet: " + sequenceName + " - " + error.toString());
    return false;
  }
}

/* ======================== TEMPLATE RETRIEVAL ======================== */

/**
 * Gets the template for a specific step from sequence-specific sheets - ROW-BASED FORMAT
 * Reads from sequence sheets where each row represents a step
 * OPTIMIZED: Can accept spreadsheetId to avoid extra property read
 * @param {string} sequenceName - The sequence name
 * @param {number} stepNumber - The step number
 * @param {string} [spreadsheetId] - Optional spreadsheet ID to avoid property lookup
 */
function getSequenceTemplateForStep(sequenceName, stepNumber, spreadsheetId) {
  if (!sequenceName || !stepNumber) {
    return null;
  }

  // CHECK EXECUTION-SCOPED CACHE FIRST
  const cachedTemplate = getTemplateFromExecutionCache(sequenceName, stepNumber);
  if (cachedTemplate) {
    return cachedTemplate;
  }

  // CACHE MISS - Fetch from spreadsheet
  const ssId = spreadsheetId || PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!ssId) {
    return null;
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(ssId);
    const sheetName = getSequenceSheetName(sequenceName);
    const sequenceSheet = spreadsheet.getSheetByName(sheetName);

    if (!sequenceSheet) {
      console.log(`Sequence sheet not found: ${sheetName}`);
      return null;
    }

    // Get all data from the sheet
    const dataRange = sequenceSheet.getDataRange();
    const data = dataRange.getValues();
    
    if (data.length <= 1) {
      console.log(`No template data found in sequence sheet: ${sheetName}`);
      return null;
    }

    // Look for the row with the matching step number
    // Format: [Step, Name, Subject, Body]
    for (let i = 1; i < data.length; i++) { // Skip header row
      const row = data[i];
      const rowStep = parseInt(row[0]);
      
      if (rowStep === stepNumber) {
        const template = {
          sequence: sequenceName,
          name: String(row[1] || `Step ${stepNumber} - ${sequenceName}`),
          subject: String(row[2] || `Step ${stepNumber} Follow-up`),
          body: String(row[3] || `Template content for step ${stepNumber}`),
          stepNumber: stepNumber
        };
        
        // Store in execution-scoped cache for reuse within this execution
        storeTemplateInExecutionCache(sequenceName, stepNumber, template);
        
        return template;
      }
    }

    console.log(`No template found for Step ${stepNumber} in sequence ${sequenceName}`);
    return null;

  } catch (error) {
    console.error(`Error getting sequence template: ${error}`);
    return null;
  }
}

/**
 * Gets all email templates for a specific sequence from its sheet.
 * @param {string} sequenceName The sequence name (without "Sequence-" prefix)
 * @returns {Array} Array of template objects with step, name, subject, body, rowIndex
 */
function getEmailTemplates(sequenceName) {
  const templates = [];
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");

  if (!spreadsheetId || !sequenceName) {
    return templates;
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const sheetName = getSequenceSheetName(sequenceName);
    const sequenceSheet = spreadsheet.getSheetByName(sheetName);

    if (!sequenceSheet) {
      console.log("getEmailTemplates: Sequence sheet not found: " + sheetName);
      return templates;
    }

    const lastRow = sequenceSheet.getLastRow();
    if (lastRow <= 1) {
      return templates; // Only header row exists
    }

    const data = sequenceSheet.getRange(2, 1, lastRow - 1, 4).getValues();

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      // Columns: Step, Name, Subject, Body
      const step = parseInt(row[0]) || 0;
      if (step >= 1 && step <= 10) {
        templates.push({
          step: step,
          name: String(row[1] || "").trim(),
          subject: String(row[2] || ""),
          body: String(row[3] || ""),
          rowIndex: i + 2 // 1-based, +1 for header
        });
      }
    }

    // Sort by step number
    templates.sort((a, b) => a.step - b.step);
    return templates;
  } catch (error) {
    console.error("Error getting email templates: " + error);
    return templates;
  }
}

/**
 * Gets the template for a specific step - UPDATED FOR ROW-BASED FORMAT
 */
function getTemplateForStep(step) {
  const templates = getEmailTemplates(); // Get all templates

  // Find the template for the specific step number
  for (const template of templates) {
    if (template.step === step) {
      return template; // Return the matching step template
    }
  }

  return null; // No matching template found
}

/* ======================== SEQUENCE STEP COUNT ======================== */

/**
 * Gets the number of active steps for a sequence (1-10, default 5)
 * @param {string} sequenceName The sequence name
 * @returns {number} Number of steps (1-10)
 */
function getSequenceStepCount(sequenceName) {
  if (!sequenceName) return 5;
  
  const key = "SEQUENCE_STEPS_" + sequenceName.replace(/\s+/g, "_");
  const stored = PropertiesService.getUserProperties().getProperty(key);
  
  if (stored) {
    const count = parseInt(stored);
    if (count >= 1 && count <= 10) {
      return count;
    }
  }
  
  return 5; // Default to 5 steps
}

/**
 * Sets the number of active steps for a sequence
 * @param {string} sequenceName The sequence name
 * @param {number} stepCount Number of steps (1-10)
 * @returns {boolean} Success status
 */
function setSequenceStepCount(sequenceName, stepCount) {
  if (!sequenceName) return false;
  
  const count = parseInt(stepCount);
  if (count < 1 || count > 10) return false;
  
  const key = "SEQUENCE_STEPS_" + sequenceName.replace(/\s+/g, "_");
  PropertiesService.getUserProperties().setProperty(key, count.toString());
  
  logAction("Sequence Config", `Set ${sequenceName} to ${count} steps`);
  return true;
}

/* ======================== SEQUENCE UPDATES ======================== */

/**
 * Updates contact sequence - NEW FUNCTION
 */
function updateContactSequence(email, newSequence) {
  const contact = getContactByEmail(email);
  if (!contact) {
    return { success: false, message: "Contact not found" };
  }

  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) {
    return { success: false, message: "No database connected" };
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
    
    if (!contactsSheet) {
      return { success: false, message: "Contacts sheet not found" };
    }

    contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.SEQUENCE + 1).setValue(newSequence);
    SpreadsheetApp.flush();
    
    logAction("Update Sequence", `Updated sequence for ${email} to ${newSequence}`);
    return { success: true };
  } catch (error) {
    logAction("Error", `Error updating sequence for ${email}: ${error.toString()}`);
    return { success: false, message: error.message };
  }
}

