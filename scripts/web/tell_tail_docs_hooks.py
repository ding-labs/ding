"""Tell-Tail channel labels and accessible Material search."""

import re


def on_config(config):
    preview = config.extra['tell_tail_preview']
    config.extra.update(
        channel_label=('Tell-Tail · Unreleased preview · build from source' if preview
                       else f"Tell-Tail docs · v{config.extra['tell_tail_version']}"),
        docs_channel='tell-tail', noindex=preview,
        public_docs_url='https://tell-tail.dev/docs/')
    return config


def on_page_markdown(markdown, page, config, files):
    if page.file.src_uri in config.extra['task_guides']:
        page.meta['search'] = {'boost': 4}
    elif page.file.src_uri.startswith('assets/'):
        page.meta['search'] = {'exclude': True}
    # A captioned product screenshot opens the original at full resolution.
    markdown = re.sub(r'^!\[([^\]]+)\]\((screens/[a-z0-9-]+\.png) "([^"]+)"\)$',
                      r'<figure class="shot" markdown="span">[![\1](\2){ loading=lazy }](\2)'
                      r'<figcaption>\3</figcaption></figure>', markdown, flags=re.M)
    if config.extra['tell_tail_preview']:
        if page.is_homepage:
            markdown += ('\n\n<a id="tell-tail-documentation"></a><a id="using-tell-tail"></a>\n'
                         '<a id="integrating-and-developing"></a><a id="plans-and-historical-evidence"></a>\n\n'
                         '[Development and historical notes](' + config.extra['repository_url'] +
                         '/blob/' + config.extra['tell_tail_ref'] + '/docs/DEVELOPMENT.md)\n')
        markdown = ('!!! warning "Unreleased preview"\n'
                    '    These guides describe a pinned source checkout and may include changes beyond the current release. '
                    '[Read the released documentation](https://tell-tail.dev/docs/).\n\n' + markdown)
    return markdown


def on_post_page(output, page, config):
    return output.replace('data-md-component="search" role="dialog"',
                          'data-md-component="search" role="dialog" aria-label="Search documentation"')
