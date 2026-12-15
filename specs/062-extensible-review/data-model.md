# Data Model: Extensible Fields and Visual Review

## Recorded field validation

A catalog value prop chooses either an existing scalar, choice or list descriptor, or a JSON Schema descriptor. A recorded field copies that descriptor into `RecordedField.valueType` (`version_fields.value_type`): `{schema: …}` for the latter, the original `type` shape for the former. New versions copy the rules used to validate their creation; saving a person's value only uses the recorded descriptor. Field values, saved inputs and reaction snapshots retain their original JSON, not the validator's output.

## Comment anchor

A comment retains its flow run, step index, version number, field name, author, timestamp and text. Its nullable `Comment.anchor` contains optional `file` and a required opaque `data` object when present. The 4 KiB limit applies to `data`; `file` follows the existing version-file path grammar. Studio validates membership in the actual version's file list inside the same decision that records the comment. Stored JSON is semantically unchanged; JSON property order is not significant.

## Mockup point

`MockupField.value` is a string naming its `.html` file. The client puts the file in the anchor context and stores `MockupPoint.data` as `{ "x": 0.25, "y": 0.5 }`, normalized to the preview viewport. The two quantities must be finite and between 0 and 1 inclusive to render. A pin resolves only when `anchor.file` equals the mockup field's value on the version where it was recorded. The app lists all comments even when a pin does not resolve.
