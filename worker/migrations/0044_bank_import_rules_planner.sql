-- The parts of a profile's import rules that tell a sheet import how to read the sheet
-- (shared/bankImport/rulesSpec.ts ImportPlannerRules): nameRoles, accountTypes and handling, as
-- one JSON object. A row from before holds none, and an import reads it exactly as before.
ALTER TABLE bank_import_rules ADD COLUMN planner_rules_json TEXT NOT NULL DEFAULT '{}';
