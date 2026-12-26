-- Expand chat message length limit from 300 to 4096 characters.
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_text_check;
ALTER TABLE chat_messages
  ADD CONSTRAINT chat_messages_text_check CHECK (char_length(text) >= 1 AND char_length(text) <= 4096);
