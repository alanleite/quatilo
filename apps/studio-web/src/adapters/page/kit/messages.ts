// Copied from Quatilo's design-system components, with English text only.

const messages: Readonly<Record<string, string>> = {
  "layout.navigation": "Main navigation",
  "layout.breadcrumb": "Breadcrumb",
  "comments.add": "Add",
  "comments.cancel": "Cancel",
  "comments.list": "Comments",
  "comments.placeholder": "Write the comment",
  "comments.target": "Commenting on {target}",
  "comments.textLabel": "Comment",
  "comments.trigger": "＋ Comment",
  "comments.triggerFor": "Comment on {target}",
  "feedback.assistant": "Assistant message",
  "feedback.confirmed": "Confirmed message",
  "field.optional": "optional",
  "reviewers.empty": "Nobody yet",
  "steps.list": "Steps",
};

const fill = (
  text: string,
  values: Readonly<Record<string, string | number>>,
) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) =>
    key in values ? String(values[key]) : all,
  );

/** The fixed interface text of the kit, in English. */
export const useMessages = () => ({
  t: (key: string, values: Readonly<Record<string, string | number>> = {}) =>
    fill(messages[key] ?? key, values),
});
