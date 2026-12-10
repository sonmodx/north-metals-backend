import "dotenv/config";
import { getDb } from "../src/config/firebase.js";
import { getDefaultFacebookPage } from "../src/config/facebookPages.js";

async function migrate() {
  const db = getDb();
  const page = getDefaultFacebookPage();

  const snapshot = await db
    .collection("conversations")
    .where("channel", "==", "facebook")
    .get();

  const batch = db.batch();
  let count = 0;

  for (const doc of snapshot.docs) {
    const data = doc.data();

    if (!data.facebookPageId) {
      batch.update(doc.ref, {
        facebookPageId: page.id,
        facebookPageName: page.name,
      });

      count++;
    }
  }

  if (count > 0) {
    await batch.commit();
  }

  console.log(`Migrated ${count} conversations to ${page.name}`);
  process.exit(0);
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
