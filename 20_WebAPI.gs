/**
 * FILE: Web API Endpoint
 * 
 * PURPOSE:
 * Provides a doPost() web app endpoint for external tools (e.g. Chrome extension)
 * to add contacts directly to the SoS Contacts sheet without manual CSV/clipboard transfer.
 * 
 * DEPLOYMENT:
 * 1. In Apps Script editor: Deploy > New deployment > Web app
 * 2. Execute as: "Me" | Who has access: "Anyone"
 * 3. Copy the web app URL and paste it into the Chrome extension settings
 * 4. Set an API key in SoS Settings and use the same key in the extension
 * 
 * KEY FUNCTIONS:
 * - doPost() - Receives JSON contacts, validates, deduplicates, and appends to sheet
 * 
 * DEPENDENCIES:
 * - 01_Config.gs: CONFIG, CONTACT_COLS
 * - 13_ZoomInfoIntegration.gs: addContactToDatabase
 * - 03_Database.gs: logAction
 * 
 * @version 1.0
 */

/**
 * Web app POST handler. Receives an array of contacts as JSON and adds them to the sheet.
 * Reuses addContactToDatabase() for validation, duplicate checking, and column mapping.
 * 
 * Expected JSON body:
 * {
 *   "apiKey": "your-secret-key",
 *   "contacts": [
 *     { "firstName": "...", "lastName": "...", "email": "...", "company": "...", ... }
 *   ]
 * }
 * 
 * Returns JSON:
 * {
 *   "success": true,
 *   "added": 3,
 *   "duplicates": 1,
 *   "errors": 0,
 *   "results": [ { "email": "...", "status": "added" }, ... ]
 * }
 */
function doPost(e) {
  try {
    console.log("doPost fired. postData exists: " + !!e.postData);
    console.log("postData type: " + (e.postData ? e.postData.type : "N/A"));
    console.log("postData length: " + (e.postData && e.postData.contents ? e.postData.contents.length : 0));
    console.log("postData contents (first 500): " + (e.postData && e.postData.contents ? e.postData.contents.substring(0, 500) : "EMPTY"));
    console.log("parameters: " + JSON.stringify(e.parameter || {}));

    if (!e.postData || !e.postData.contents) {
      console.error("No POST body received. Request may have been redirected from POST to GET.");
      return buildJsonResponse_({ success: false, error: "No POST body received" }, 400);
    }

    const payload = JSON.parse(e.postData.contents);
    console.log("Parsed payload. Contacts count: " + (payload.contacts ? payload.contacts.length : 0));
    
    const storedKey = PropertiesService.getUserProperties().getProperty("WEB_API_KEY");
    if (storedKey && payload.apiKey !== storedKey) {
      return buildJsonResponse_({ success: false, error: "Invalid API key" }, 403);
    }

    const contacts = payload.contacts;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      console.error("Contacts array is empty or missing.");
      return buildJsonResponse_({ success: false, error: "No contacts provided" }, 400);
    }

    const results = [];
    let addedCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;

    for (const contact of contacts) {
      try {
        const companyName = (contact.company || "").trim();
        const normalizedFirstName = (contact.firstName || "").trim() || companyName || "Contact";
        const normalizedLastName = (contact.lastName || "").trim() || "Team";

        const result = addContactToDatabase({
          firstName: normalizedFirstName,
          lastName: normalizedLastName,
          email: contact.email || "",
          company: companyName,
          title: contact.title || "",
          notes: contact.notes || "",
          workPhone: contact.workPhone || "",
          personalPhone: contact.personalPhone || "",
          tags: contact.tags || "",
          sequence: contact.sequence || "",
          industry: contact.industry || "",
          priority: contact.priority || "Medium"
        });
        console.log("addContactToDatabase result for " + contact.email + ": " + JSON.stringify(result));

        if (result.success) {
          addedCount++;
          results.push({ email: contact.email, status: "added" });
        } else if (result.message && result.message.includes("already exists")) {
          duplicateCount++;
          results.push({ email: contact.email, status: "duplicate" });
        } else {
          errorCount++;
          results.push({ email: contact.email, status: "error", message: result.message });
        }
      } catch (contactError) {
        errorCount++;
        results.push({ email: contact.email || "unknown", status: "error", message: contactError.message });
      }
    }

    logAction("Web API Import", `Added ${addedCount}, duplicates ${duplicateCount}, errors ${errorCount} from Chrome extension.`);

    return buildJsonResponse_({
      success: true,
      added: addedCount,
      duplicates: duplicateCount,
      errors: errorCount,
      results: results
    });

  } catch (error) {
    console.error("doPost error: " + error);
    return buildJsonResponse_({ success: false, error: error.message }, 500);
  }
}

/**
 * Builds a JSON ContentService response.
 */
function buildJsonResponse_(data, statusCode) {
  return ContentService.createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Required for web app deployment. Returns a simple status page.
 */
function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "ok",
    app: "SoS Web API",
    version: "1.0"
  })).setMimeType(ContentService.MimeType.JSON);
}
