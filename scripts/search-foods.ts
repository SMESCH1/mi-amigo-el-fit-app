import "./load-env";
import { getDb } from "@/db/client";
import { searchFoods } from "@/foods/search";

const query = process.argv.slice(2).join(" ");
if (!query) {
  console.error("Uso: npm run foods:search -- <texto>");
  process.exit(1);
}

for (const f of searchFoods(getDb(), query)) {
  console.log(
    `${String(f.id).padStart(5)}  ${f.name}  |  ${f.kcal} kcal  P ${f.proteinG}  C ${f.carbsG}  G ${f.fatG}  [${f.source}${f.sourceRef ? ` ${f.sourceRef}` : ""}]`,
  );
}
