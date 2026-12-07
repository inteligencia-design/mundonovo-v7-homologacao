# Despesas ADM em homologação

O Card 13 abre o Smart Scan após a validação da sessão do portal. A conferência ocorre na memória do navegador. O ZXing 0.2.1 é servido pelo próprio GitHub Pages e seu pacote foi conferido com o SHA-512 publicado no npm.

O leitor reconhece chaves de NF-e, NFC-e, CT-e e CT-e OS, inclusive com CNPJ alfanumérico. O Smart Scan extrai chaves de QR Codes fiscais reconhecidos sem abrir o endereço. A validação do dígito verificador segue a Nota Técnica Conjunta DFe 2025.001. A importação de XML confere a chave e os campos disponíveis e mantém divergências visíveis. A situação fiscal precisa de confirmação no canal autorizado.

## Verificação local

Edge Chromium com dados fictícios e respostas de sessão simuladas.

| Caso | Resultado |
| --- | --- |
| Acesso direto sem sessão e navegação pelo Card 13 | Redirecionamento ao login e abertura do Smart Scan verificados |
| Cards 11 e 12 como vizinhos | Presença verificada na página inicial simulada |
| QR Code do Paraná e QR Code externo | Extração da chave fiscal e rejeição da URL externa verificadas |
| Code 128 | Leitura de chave com CNPJ alfanumérico verificada |
| Digitação de chave | Aceitação da chave válida e rejeição do dígito incorreto verificadas |
| XML | Preenchimento de valor e itens, erro de XML inválido e divergência de fornecedor verificados |
| Câmera simulada | Preferência pela câmera traseira, mensagem de permissão negada e encerramento após leitura verificados |
| Tela de 390 px | Largura e distribuição dos controles verificadas |

Pendências de homologação incluem câmera física em Android e iPhone, login MFA com conta de teste e documento real autorizado.

A persistência requer um ambiente de homologação identificado para os dados financeiros, permissões por módulo e testes de isolamento. Smart Supplier, OCR, PDF, aprovações, orçamento, painel e exportações permanecem pendentes.
