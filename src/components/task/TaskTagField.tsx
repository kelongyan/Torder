import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { parseTagsInput } from "../../utils/taskHelpers";

export function TaskTagField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [tags, setTags] = useState(() => parseTagsInput(value));
  const [text, setText] = useState("");

  function update(nextTags: string[], nextText: string) {
    setTags(nextTags);
    setText(nextText);
    onChange([...nextTags, nextText].join(" "));
  }

  function commit() {
    if (text) update(parseTagsInput(value), "");
  }

  return (
    <div className="form-field">
      <label htmlFor={inputId}>标签</label>
      <div className="task-create-tag-field">
        {tags.map((tag) => (
          <span key={tag} className="task-create-tag">
            <span>{tag}</span>
            <button
              type="button"
              aria-label={`移除标签 ${tag}`}
              onClick={() => {
                update(
                  tags.filter((item) => item !== tag),
                  text,
                );
                inputRef.current?.focus();
              }}
            >
              <X aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          ref={inputRef}
          value={text}
          placeholder="输入后回车添加…"
          autoComplete="off"
          onChange={(event) => update(tags, event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              commit();
            }
          }}
        />
      </div>
    </div>
  );
}
