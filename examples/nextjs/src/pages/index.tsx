import Link from 'next/link'
export default (): any => (
    <div>
        <Link href="/about">About</Link>{' '}
        <a href="/openid/signin">Signin</a>
        <br />
        <div>
            Welcome to a basic Next.js Web Application served by the
            openid-client-server module{' '}
        </div>
    </div>
)
