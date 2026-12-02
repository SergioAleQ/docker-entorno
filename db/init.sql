CREATE TABLE IF NOT EXISTS integrantes (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    codigo VARCHAR(20)
);

INSERT INTO integrantes (nombre, codigo) VALUES
    ('Sergio Alejandro Quintero Bolivar', '2559869'),
    ('Juan Camilo Garcia Solarte', '2559819');
