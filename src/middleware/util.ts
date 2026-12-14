import type {OutgoingHttpHeaders, ServerResponse} from 'http'

export const redirectResponse = (
    location: string,
    res: ServerResponse
): void => {
    res.writeHead(302, {
        Location: location
    })

    res.end()
}

export const sendJsonResponse = (
    status: number,
    json: unknown,
    res: ServerResponse
): void => {
    const payload = JSON.stringify(json)
    sendResponse(
        status,
        {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(payload)
        },
        payload,
        res
    )
}

export const sendResponse = (
    status: number,
    headers: OutgoingHttpHeaders,
    payload: string,
    res: ServerResponse
): void => {
    res.writeHead(status, headers)
    res.end(payload)
}
