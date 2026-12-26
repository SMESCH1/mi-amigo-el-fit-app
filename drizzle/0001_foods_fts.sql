CREATE VIRTUAL TABLE `foods_fts` USING fts5(`food_id` UNINDEXED, `text`, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER `foods_fts_ai` AFTER INSERT ON `foods` BEGIN
  INSERT INTO `foods_fts` (`food_id`, `text`)
  VALUES (new.`id`, new.`name` || ' ' || coalesce(new.`brand`, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `foods_fts_au` AFTER UPDATE OF `name`, `brand` ON `foods` BEGIN
  DELETE FROM `foods_fts` WHERE `food_id` = old.`id`;
  INSERT INTO `foods_fts` (`food_id`, `text`)
  SELECT new.`id`, new.`name` || ' ' || coalesce(new.`brand`, '') || ' ' ||
    coalesce((SELECT group_concat(`alias`, ' ') FROM `food_aliases` WHERE `food_id` = new.`id`), '');
END;
--> statement-breakpoint
CREATE TRIGGER `foods_fts_ad` AFTER DELETE ON `foods` BEGIN
  DELETE FROM `foods_fts` WHERE `food_id` = old.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `food_aliases_fts_ai` AFTER INSERT ON `food_aliases` BEGIN
  DELETE FROM `foods_fts` WHERE `food_id` = new.`food_id`;
  INSERT INTO `foods_fts` (`food_id`, `text`)
  SELECT f.`id`, f.`name` || ' ' || coalesce(f.`brand`, '') || ' ' ||
    coalesce((SELECT group_concat(`alias`, ' ') FROM `food_aliases` WHERE `food_id` = f.`id`), '')
  FROM `foods` f WHERE f.`id` = new.`food_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `food_aliases_fts_ad` AFTER DELETE ON `food_aliases` BEGIN
  DELETE FROM `foods_fts` WHERE `food_id` = old.`food_id`;
  INSERT INTO `foods_fts` (`food_id`, `text`)
  SELECT f.`id`, f.`name` || ' ' || coalesce(f.`brand`, '') || ' ' ||
    coalesce((SELECT group_concat(`alias`, ' ') FROM `food_aliases` WHERE `food_id` = f.`id`), '')
  FROM `foods` f WHERE f.`id` = old.`food_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `food_aliases_fts_au` AFTER UPDATE ON `food_aliases` BEGIN
  DELETE FROM `foods_fts` WHERE `food_id` IN (old.`food_id`, new.`food_id`);
  INSERT INTO `foods_fts` (`food_id`, `text`)
  SELECT f.`id`, f.`name` || ' ' || coalesce(f.`brand`, '') || ' ' ||
    coalesce((SELECT group_concat(`alias`, ' ') FROM `food_aliases` WHERE `food_id` = f.`id`), '')
  FROM `foods` f WHERE f.`id` IN (old.`food_id`, new.`food_id`);
END;
