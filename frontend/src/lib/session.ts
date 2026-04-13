let _clientId = ''

export function getClientId(): string {
  return _clientId
}

export function setClientId(id: string): void {
  _clientId = id
}
