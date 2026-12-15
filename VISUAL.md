# Referência visual

Parâmetros verificados no CSS público do eproc TJMG em 15/12/2026, sem autenticação:

- Interface `.bootstrap-styles`: Roboto, peso 400, tamanho 0.88rem, entrelinha 1.5.
- Barra superior: 48px. Menu lateral: 277px, fundo #2e373c.
- Links do menu: 0.81rem, peso 400, espaçamento 0.1px.
- Botão primário: #007ebd.
- Cabeçalhos de tabela: fundo #e9ecef, texto #495057, bordas #dee2e6.
- Peças/minutas: Times New Roman, Georgia, Times, serif; parágrafo padrão 13pt, entrelinha 1.2; título 16pt; cabeçalho 14pt.

Os parâmetros foram aplicados em CSS próprio, sem incorporar o bundle do tribunal ou o código-fonte do eproc. As capturas do usuário orientaram a sequência painel → detalhes do processo → documento. Elas não integram o repositório.

Fontes de consulta:

- https://eproc1g.tjmg.jus.br/eproc/css/dist/bundle-global.b2da91f9a97c86b5.css
- https://eproc1g.tjmg.jus.br/eproc/css/dist/bundle-bs4.ea92f4f378a18172.css

Roboto: Christian Robertson / Google, distribuída por `@fontsource/roboto` v4.5.8 (Roboto v30). Arquivos WOFF2 de pesos 400, 500 e 700 incluídos localmente. A licença Apache 2.0 da fonte está em `public/fonts/LICENSE-Roboto.txt`; fonte original: https://github.com/googlefonts/roboto-2. Times New Roman é uma fonte do sistema no Windows; seus arquivos proprietários não são redistribuídos. O PDF usa a fonte padrão Times-Roman como equivalente disponível no gerador.

Pendências de fidelidade: iconografia, editor rico de minutas e telas próprias de magistrado. O menu apresenta apenas ações implementadas no simulador.

Brasão de Minas Gerais: arquivo público do Portal MG, incluído sem alteração para o cabeçalho do ambiente de treinamento. Fonte: https://www.mg.gov.br/sites/default/files/assets/documentos/brasao_de_minas_gerais.png . O projeto não é serviço oficial do TJMG.
