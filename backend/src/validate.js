const MAX_TITLE_LENGTH = 200;

export function validateTitle(title) {
  if (typeof title !== "string") {
    return "Title is required.";
  }

  const trimmed = title.trim();
  if (!trimmed) {
    return "Title is required.";
  }

  if (trimmed.length > MAX_TITLE_LENGTH) {
    return `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`;
  }

  return null;
}

export function validateCompleted(completed) {
  if (typeof completed !== "boolean") {
    return "Completed must be true or false.";
  }

  return null;
}
