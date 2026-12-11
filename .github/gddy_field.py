"""Print the first value found for any of the given keys in a gddy JSON output file.

Usage: python3 gddy_field.py FILE KEY [KEY...]
Looks in next_actions params first (e.g. {"import-id": {"value": "..."}}), then anywhere in the document.
"""
import json
import sys


def walk(node, key):
    if isinstance(node, dict):
        if key in node:
            v = node[key]
            if isinstance(v, dict) and "value" in v:
                v = v["value"]
            if isinstance(v, (str, int)) and str(v):
                return str(v)
        for child in node.values():
            found = walk(child, key)
            if found:
                return found
    elif isinstance(node, list):
        for child in node:
            found = walk(child, key)
            if found:
                return found
    return ""


def find_app(path, needles):
    """Print the id of the first app object whose JSON contains any of the needles (name, dashboard id, hostname)."""
    try:
        text = open(path).read()
        doc = json.loads(text[text.index("{"):])
    except Exception:
        return
    found = []

    def visit(node):
        if isinstance(node, dict):
            if "id" in node and ("name" in node or "urls" in node or "status" in node):
                found.append(node)
            for child in node.values():
                visit(child)
        elif isinstance(node, list):
            for child in node:
                visit(child)

    visit(doc)
    for needle in needles:
        for app in found:
            if needle and needle.lower() in json.dumps(app).lower():
                print(app["id"])
                return


def main():
    if sys.argv[1] == "--find-app":
        find_app(sys.argv[2], sys.argv[3:])
        return
    path, keys = sys.argv[1], sys.argv[2:]
    try:
        text = open(path).read()
        doc = json.loads(text[text.index("{"):])
    except Exception:
        return
    for key in keys:
        found = walk(doc, key)
        if found:
            print(found)
            return


main()
