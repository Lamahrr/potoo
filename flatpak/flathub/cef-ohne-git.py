#!/usr/bin/env python3
"""CEF reads its version and, for make_distrib.py, its origin from git, the Flathub build has an archive without history.
Takes it from the environment instead: CEF_COMMIT_HASH, CEF_COMMIT_NUMBER, CEF_VERSION_MINOR, CEF_VERSION_PATCH."""
import sys

path = sys.argv[1] + '/tools/cef_version.py'
text = open(path).read()
for method, value in [
    ('get_cef_commit_components',
     "{'HASH': os.environ['CEF_COMMIT_HASH'], 'NUMBER': os.environ['CEF_COMMIT_NUMBER']}"),
    ('get_cef_branch_version_components',
     "{'MINOR': int(os.environ['CEF_VERSION_MINOR']), 'PATCH': int(os.environ['CEF_VERSION_PATCH'])}"),
]:
    head = '  def %s(self):\n' % method
    start = text.index(head)
    docstring_end = text.index('\n', text.index('"""', start) + 3) + 1
    text = text[:docstring_end] + '    return %s\n' % value + text[docstring_end:]
# The archive is the release branch: no need to ask git
old = '    on_release_branch = (\n'
assert old in text
text = text.replace(old, "    on_release_branch = 'CEF_COMMIT_HASH' in os.environ or (\n")
open(path, 'w').write(text)

# make_distrib.py asks git_util about the CEF folder
path = sys.argv[1] + '/tools/git_util.py'
text = open(path).read()
text += """

def _cef_archive(path):
  here = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
  return 'CEF_COMMIT_HASH' in os.environ and os.path.realpath(path) == here


for _name, _value in [('is_checkout', lambda: True),
                      ('get_url', lambda: 'https://github.com/chromiumembedded/cef.git'),
                      ('get_hash', lambda: os.environ['CEF_COMMIT_HASH']),
                      ('get_commit_number', lambda: os.environ['CEF_COMMIT_NUMBER'])]:
  def _wrap(original, value):
    def wrapped(path='.', *args, **kwargs):
      return value() if _cef_archive(path) else original(path, *args, **kwargs)
    return wrapped
  globals()[_name] = _wrap(globals()[_name], _value)
"""
open(path, 'w').write(text)
