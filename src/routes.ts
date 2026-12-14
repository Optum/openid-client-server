export function canonicalPath(path: string): string {
    if (
        !/^\/[a-z0-9/._~@!$&'()+,=-]*$/i.test(path) ||
        path.includes('//') ||
        path.split('/').some(part => part.endsWith('.'))
    ) {
        throw new Error('invalid request path')
    }
    return path.replace(/\/$/, '').toLowerCase() || '/'
}

export function subtree(path: string, base: string): boolean {
    return base === '/' || path === base || path.startsWith(base + '/')
}

export function returnPath(value: string | undefined, origin: string): string {
    try {
        if (!value || /[\\\x00-\x20\x7f]/.test(value) || value.startsWith('//'))
            return '/'
        const target = new URL(value, origin)
        if (target.origin !== origin || target.username || target.password)
            return '/'
        canonicalPath(target.pathname)
        return target.pathname + target.search
    } catch {
        return '/'
    }
}

// Static handlers and Next.js can expose a page under additional paths.
export function pagePaths(path: string): string[] {
    const page = path
        .replace(/^\/_next\/data\/[^/]+\/(.+)\.json$/, '/$1')
        .replace(/\.html$/, '')
    return [path, page, page.replace(/\/index$/, '') || '/']
}
