"""Publish Tell-Tail's own guides at immutable source revisions, never floating main."""
import json
from pathlib import Path
import posixpath
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit
import yaml

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / 'content/tell-tail'
PRODUCT = json.loads((ROOT / 'content/tell-tail.json').read_text())
PAGES = {
    'README.md': ('usage.md', 'CLI and webhooks'),
    'docs/WEB-DASHBOARD.md': ('dashboard.md', 'Browser dashboard'),
    'docs/APPLE-UNIFIED.md': ('apple-unified.md', 'Apple unified logs'),
    'docs/OPERATIONS.md': ('operations.md', 'Operating limits'),
    'docs/WEB-SERVER.md': ('web-server.md', 'HTTP and SSE API'),
    'docs/WEB-FRAMES.md': ('web-frames.md', 'Frame reference'),
    'docs/SNAPSHOTS.md': ('snapshots.md', 'Snapshot API'),
    'docs/OUTPUT.md': ('output.md', 'Output and backpressure'),
    'docs/DESKTOP-ACTIVITY.md': ('desktop-activity.md', 'AI Activity'),
    'docs/PLUGIN-TRACING.md': ('plugin-tracing.md', 'Plugin and collector'),
    'docs/LOG-SOURCES.md': ('log-sources.md', 'Application log sources'),
    'docs/WORKSPACES.md': ('workspaces.md', 'Workspaces'),
    'docs/MCP.md': ('mcp.md', 'MCP diagnostics'),
    'docs/DEMO.md': ('demo.md', 'Built-in demo'),
    'docs/LOG-FORMATS.md': ('log-formats.md', 'Log format recognition'),
    'docs/MONITORING.md': ('monitoring.md', 'Understanding a live log stream'),
}
MEDIA = {
    'docs/design/desktop-activity-implemented.png': 'assets/tell-tail/desktop-activity-implemented.png',
}
REFERENCE = [
    ('Application logs', ['dashboard', 'log-sources', 'demo', 'log-formats', 'monitoring', 'apple-unified', 'operations']),
    ('AI and MCP', ['desktop-activity', 'plugin-tracing', 'mcp', 'workspaces']),
    ('APIs and output', ['web-server', 'web-frames', 'snapshots', 'output']),
]


def stage_guides(checkout, docs, ref):
    """Old pins use the frozen release guides. Never fill holes in a new bundle from them."""
    guides = checkout / 'docs/guides'
    if not guides.exists():
        guides = CONTENT
    nav = yaml.safe_load((guides / 'navigation.yml').read_text())
    if not (guides / 'index.md').is_file():
        raise FileNotFoundError(guides / 'index.md')
    tasks = []
    for guide in sorted(guides.glob('*.md')):
        if guide.name == 'cli.md' and guides == CONTENT:
            continue
        target = docs / guide.name
        if target.exists():
            raise ValueError(f'Guide shadows a reference page: {guide.name}')
        target.write_text(guide.read_text().replace('{{version}}', PRODUCT['version']).replace('{{ref}}', ref))
        tasks.append(guide.name)
    shutil.copytree(guides / 'screens', docs / 'screens')
    if guides != CONTENT:
        # New pins own the complete order, including the reference groups.
        return nav, tasks
    titles = {Path(file).stem: title for file, title in PAGES.values()}
    reference = [{titles['usage']: 'usage.md'}]
    for group, pages in REFERENCE:
        reference.append({group: [{titles[name]: name + '.md'} for name in pages]})
    return nav + [{'Reference': reference}], tasks


def section(text, start, end):
    """Require known boundaries so a changed release can't silently lose a section."""
    i = text.index(start)
    return text[i:text.index(end, i)].strip()


def reference_pages(checkout):
    pages = PAGES.copy()
    if (checkout / 'docs/COMMANDS.md').is_file():
        pages['docs/COMMANDS.md'] = pages.pop('README.md')
    return pages


def legacy_reference_text(source, text, ref):
    if source == 'README.md':
        # Publish the CLI tables and payload examples without embedding the entire project README.
        alerts = (section(text, '## Webhook alerts', 'For a quick demo from a source checkout') + '\n\n'
                  + section(text, 'The rule uses `(error + fatal)', '## What is counted'))
        text = ((CONTENT / 'cli.md').read_text()
                .replace('{{inputs}}', section(text, '## Inputs and output', '## Local web dashboard'))
                .replace('{{alerts}}', alerts)
                .replace('{{ref}}', ref))
    elif source == 'docs/MCP.md':
        text = '# Passive MCP diagnostics\n\n[Install Tell-Tail](install.md) and run `tell-tail mcp --open`.\n\n' + text[text.index('Automatic client discovery'):]
    elif source == 'docs/PLUGIN-TRACING.md':
        text = text.replace(section(text, 'For the older skill-based installation', '## Build a standalone plugin ZIP'), '')
        text = text.replace('Available in Tell-Tail 0.5.0 with the default `web` feature. ', '')
    return text


def rewrite_links(markdown, source_path, pages, ref):
    """Keep published guides local; link other repository files to the pinned source."""
    def link(match):
        target = match[1]
        parsed = urlsplit(target)
        if parsed.scheme or parsed.netloc or not parsed.path or target.startswith('/'):
            return match[0]
        path = posixpath.normpath(posixpath.join(posixpath.dirname(source_path), parsed.path))
        fragment = '#' + parsed.fragment if parsed.fragment else ''
        if path in MEDIA:
            return '](' + MEDIA[path] + fragment + ')'
        if path.startswith('docs/guides/screens/'):
            return '](' + path.removeprefix('docs/guides/') + fragment + ')'
        if path in pages:
            return '](' + pages[path][0] + fragment + ')'
        return '](' + PRODUCT['repositoryUrl'] + '/blob/' + ref + '/' + path + fragment + ')'
    return re.sub(r'\]\(([^\s)]+)\)', link, markdown)


def build_tell_tail(output, workspace):
    checkout = workspace / 'tell-tail-source'
    subprocess.run(['git', 'init', '-q', str(checkout)], check=True)
    subprocess.run(['git', '-C', str(checkout), 'remote', 'add', 'origin', PRODUCT['repositoryUrl'] + '.git'], check=True)
    for preview, ref in ((False, PRODUCT['docsRef']), (True, PRODUCT['previewRef'])):
        if not re.fullmatch(r'[0-9a-f]{40}', ref):
            raise ValueError('Tell-Tail docs must pin a full commit SHA')
        subprocess.run(['git', '-C', str(checkout), 'fetch', '-q', '--depth=1', 'origin', ref], check=True)
        subprocess.run(['git', '-C', str(checkout), 'checkout', '-q', '--detach', ref], check=True)
        stage = workspace / ('tell-tail-preview' if preview else 'tell-tail-stable')
        docs = stage / 'docs'
        docs.mkdir(parents=True)
        references = reference_pages(checkout)
        # Keep older links into README sections on the same hosted usage page.
        pages = {**PAGES, **references, 'docs/README.md': ('index.md', 'Quickstart')}
        for source, (target, _) in references.items():
            markdown = (checkout / source).read_text()
            # Release snapshots still contain links to the former publishing origin.
            markdown = markdown.replace('[Ding docs](https://docs.ding.ing/tell-tail/', '[Tell-Tail docs](https://docs.ding.ing/tell-tail/')
            markdown = markdown.replace('https://docs.ding.ing/tell-tail/', PRODUCT['websiteUrl'] + '/docs/')
            markdown = markdown.replace('[Ding docs](https://docs.ding.ing/)', '[Tell-Tail home](' + PRODUCT['websiteUrl'] + '/)')
            repository = PRODUCT['repositoryUrl']
            markdown = markdown.replace('https://github.com/ding-labs/tell-tail', repository)
            if not preview:
                markdown = markdown.replace(f'git clone {repository}.git',
                                            f'git clone --branch {PRODUCT["releaseRef"]} {repository}.git')
            markdown = rewrite_links(markdown, source, pages, ref)
            if 'README.md' in references:
                markdown = legacy_reference_text(source, markdown, ref)
            (docs / target).write_text(markdown)
        nav, tasks = stage_guides(checkout, docs, ref)
        # Keep the worked example on the same pinned adapter and calls as the reference.
        shutil.copy2(checkout / 'tests/fixtures/tool-trace/reliability.ndjson', docs / 'reliability.ndjson')
        shutil.copytree(ROOT / 'design/assets', docs / 'assets')
        for source, target in MEDIA.items():
            shutil.copy2(checkout / source, docs / target)
        (docs / 'stylesheets').mkdir()
        shutil.copy2(ROOT / 'design/tokens.css', docs / 'stylesheets/tokens.css')
        shutil.copy2(ROOT / 'docs/stylesheets/extra.css', docs / 'stylesheets/extra.css')
        config = yaml.safe_load((ROOT / 'mkdocs.yml').read_text())
        path = 'docs/next/' if preview else 'docs/'
        destination = output / path
        config.update(site_name='Tell-Tail', site_description='Tell-Tail is tail -f for agents. Watch AI tool calls alongside your app logs and inspect failures in your terminal or browser.',
                      site_url=PRODUCT['websiteUrl'] + '/' + path,
                      copyright='Tell-Tail · MIT · Created and maintained by <a href="https://github.com/zuchka">Matt Abrams</a>',
                      docs_dir=str(docs), site_dir=str(destination),
                      hooks=[str(ROOT / 'scripts/web/tell_tail_docs_hooks.py')],
                      nav=nav,
                      extra={'repository_url': PRODUCT['repositoryUrl'], 'tell_tail_preview': preview, 'tell_tail_ref': ref, 'tell_tail_version': PRODUCT['version']})
        shutil.copy2(CONTENT / 'guides.css', docs / 'stylesheets/guides.css')
        config['extra_css'].append('stylesheets/guides.css')
        shutil.copy2(CONTENT / 'tables.js', docs / 'tables.js')
        config['extra_javascript'] = ['tables.js']
        config['markdown_extensions'].append('md_in_html')
        config['extra']['task_guides'] = tasks
        config['theme']['features'].remove('navigation.sections')
        config['theme']['logo'] = config['theme']['favicon'] = 'assets/tell-tail/logo.svg'
        config['theme']['custom_dir'] = str(ROOT / 'docs/overrides')
        config_file = stage / 'mkdocs.yml'
        config_file.write_text(yaml.safe_dump(config, sort_keys=False))
        subprocess.run([sys.executable, '-m', 'mkdocs', 'build', '--strict', '-f', str(config_file)], check=True)
        (destination / 'build-info.json').write_text(json.dumps({'product': 'tell-tail', 'source': ref,
            'version': PRODUCT['version'], 'channel': 'preview' if preview else 'stable'}, indent=2) + '\n')
        if preview:
            (destination / 'sitemap.xml').unlink(missing_ok=True)
            (destination / 'sitemap.xml.gz').unlink(missing_ok=True)
