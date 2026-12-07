const FIELD_MAP = {
  วันที่ทำรายการ: "transactionDate",
  เลขที่รายการ: "transactionNumber",
  ชื่อลูกค้า: "customerName",
  รหัสแคท: "categoryCode",
  ราคาที่ตกลงซื้อ: "agreedPrice",
  เลขพัสดุ: "trackingNumber",
  ชื่อแอดมินผู้บันทึก: "adminName",
  หมายเหตุ: "note",
};

export function parseTradeSummary(message) {
  if (typeof message !== "string" || !message.includes("สรุปรายการซื้อ-ขาย")) {
    return null;
  }

  const record = {
    transactionDate: "",
    transactionNumber: "",
    customerName: "",
    categoryCode: "",
    agreedPrice: "",
    trackingNumber: "",
    adminName: "",
    note: "",
  };

  for (const line of message.split(/\r?\n/)) {
    const match = line.match(/^([^:：]+)\s*[:：]\s*(.*)$/);

    if (!match) continue;

    const label = match[1].trim();
    const value = match[2].trim();
    const field = FIELD_MAP[label];

    if (field) {
      record[field] = value;
    }
  }

  return record;
}
