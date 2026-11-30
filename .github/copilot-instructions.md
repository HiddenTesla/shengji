# Misc
- This file iteself is not to be committed so far.

# Chat
- Follow the language of prompt.

# Code style:
- Always use LF for line ending, no CRLF.
- When new files created, not only should them use LF (NO CRLF) in disk, but use LF in memory as well.
- When new files created, execute a `git add` commond, but do not commit or push.
- All text files must end with a LF, to avoid git "No new line" .
- Use 2-space for indent.
- Add a trailing comma for multi-line, as long as the syntax allows.
  E.g.
  ```python
  arrs = [
    1,
    2,
    3, -- there is a trailing comma here
  ]
  ```
  ```java
  enum Foo {
    foo0,
    foo1,
    foo2,   
  }
  ```

- Use double quotes for string literals **only where single and double quotes are basically equivalent**
  (e.g. TypeScript/JavaScript strings, Python `str` literals).
  Apply this to new or modified code; do not churn unrelated files just to change quotes.
  - Use single quotes only when they avoid escaping a double quote inside the string.
  - Keep the quote type when it is not interchangeable, or when it defines the literal type:
    * JavaScript/TypeScript template literals (backticks) used for interpolation or multi-line strings.
    * Character/rune literals in C, C++, C#, Java, Go, Rust, etc. (`'a'` is not a string).
    * Shell (single quotes disable `$` expansion), SQL (single quotes are strings; double quotes are identifiers
      in PostgreSQL/SQLite), PHP (double quotes interpolate `$vars`), JSON (double quotes are required).
    * HTML/JSX attributes: keep the quoting style required by the markup.
  - Examples:
    ```ts
    // Prefer double quotes
    const suit = "trump";
    import Card from "./Card.tsx";

    // Keep single quotes only to avoid escaping
    const label = 'He said "hello"';

    // Keep template literals for interpolation / multi-line text
    const text = `Player ${name}`;
    ```
    ```python
    name = "north"
    message = 'He said "hi"'
    ```
    ```java
    String name = "north";
    char suit = 'S'; // char literal, not a string
    ```
