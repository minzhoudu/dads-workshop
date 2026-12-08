import { seedSharedData } from "@/db/seed";

seedSharedData()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
