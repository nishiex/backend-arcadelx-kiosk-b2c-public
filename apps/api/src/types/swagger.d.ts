declare module "swagger-jsdoc" {
  function swaggerJsdoc(options: swaggerJsdoc.Options): Record<string, unknown>;
  namespace swaggerJsdoc {
    type Options = Record<string, unknown>;
  }
  export default swaggerJsdoc;
}

declare module "swagger-ui-express" {
  const swaggerUi: any;
  export default swaggerUi;
}
