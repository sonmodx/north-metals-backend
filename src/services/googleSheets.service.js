import { google } from "googleapis";
import { JWT } from "google-auth-library";

const auth = new JWT({
  email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

const sheets = google.sheets({
  version: "v4",
  auth,
});

export async function appendTradeRecord(record) {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  const sheetTab = process.env.GOOGLE_SHEET_TAB || "Transactions";

  if (!spreadsheetId) {
    throw new Error("GOOGLE_SHEET_ID is not configured");
  }

  const values = [
    [
      record.transactionDate,
      record.transactionNumber,
      record.customerName,
      record.categoryCode,
      record.agreedPrice,
      record.trackingNumber,
      record.adminName,
      record.note,
    ],
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `'${sheetTab}'!A:H`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values },
  });
}
