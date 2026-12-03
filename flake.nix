{
  description = "Ambiente de desarrollo de SiPer";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    coderun = {
      url = "github:codenautas/coderun";
      flake = false;
    };
  };

  outputs = { self, nixpkgs, coderun }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      herramientas = [
        pkgs.nodejs_22
        pkgs.postgresql_18
        pkgs.git
        pkgs.yq-go
      ];
      coderunDevel = "${coderun}/devel";

      basicas = [
        pkgs.bashInteractive
        pkgs.coreutils
        pkgs.findutils
        pkgs.gnugrep
        pkgs.gnused
        pkgs.gawk
        pkgs.gnutar
        pkgs.gzip
        pkgs.procps
        pkgs.less
        pkgs.nano
        pkgs.which
        pkgs.curl
        pkgs.glibc.bin
      ];

      entrypoint = pkgs.writeShellScript "entrypoint" ''
        if [ "$#" -gt 0 ]; then
          exec "$@"
        fi
        cd /workspace
        if [ -f local-config.yaml ] && [ -d local-pg/data ]; then
          . pg-env.sh
          start_pg_if_stopped || echo "Fallo el inicio de PostgreSQL, el detalle esta en local-pg/postgres.log"
        fi
        exec sleep infinity
      '';

      bashrc = pkgs.writeTextDir "etc/bashrc" ''
        PS1='\u@\h:\w\$ '
        if [ -f /workspace/local-config.yaml ]; then
          pushd /workspace > /dev/null
          . pg-env.sh
          popd > /dev/null
        fi
        alias ls='ls --color=auto'
        alias grep='grep --color=auto'      
      '';
    in {
      devShells.${system}.default = pkgs.mkShell {
        packages = herramientas;
        shellHook = ''
          export PATH="${coderunDevel}:$PATH"
          . pg-env.sh
          if [ ! -f local-config.yaml ]; then
            echo "El ambiente no esta instalado: no existe local-config.yaml"
          elif [ ! -d "$PGDATA" ]; then
            echo "El ambiente no esta instalado: no existe la instancia de PostgreSQL en local-pg/data"
          elif [ -z "$PGPORT" ]; then
            echo "No se pudo leer db.port de local-config.yaml"
          elif ! start_pg_if_stopped; then
            echo "Fallo el inicio de PostgreSQL, el detalle esta en local-pg/postgres.log"
          fi
        '';
      };

      apps.${system}.install = {
        type = "app";
        program = "${pkgs.writeShellApplication {
          name = "install";
          runtimeInputs = herramientas;
          text = ''
            export PATH="${coderunDevel}:$PATH"
            install-dev-env
          '';
        }}/bin/install";
      };

      packages.${system}.devImage = pkgs.dockerTools.buildLayeredImage {
        name = "siper-dev";
        tag = "latest";
        contents = herramientas ++ basicas ++ [
          pkgs.dockerTools.usrBinEnv
          pkgs.dockerTools.binSh
          pkgs.dockerTools.caCertificates
          bashrc
        ];
        fakeRootCommands = ''
          mkdir -p tmp home/dev workspace lib64 etc
          chmod 1777 tmp
          printf 'root:x:0:0::/root:/bin/bash\ndev:x:1000:1000::/home/dev:/bin/bash\n' > etc/passwd
          printf 'root:x:0:\ndev:x:1000:\n' > etc/group
          chown 1000:1000 home/dev workspace
          ln -s ${pkgs.nix-ld}/libexec/nix-ld lib64/ld-linux-x86-64.so.2
        '';
        config = {
          User = "1000:1000";
          WorkingDir = "/workspace";
          Entrypoint = [ "${entrypoint}" ];
          Env = [
            "PATH=${coderunDevel}:/bin:/usr/bin"
            "HOME=/home/dev"
            "LANG=C.UTF-8"
            "BP_TEST_BENCHMARKS=local-nix"
            "SSL_CERT_FILE=/etc/ssl/certs/ca-bundle.crt"
            "NIX_LD=${pkgs.stdenv.cc.bintools.dynamicLinker}"
            "NIX_LD_LIBRARY_PATH=${pkgs.lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib pkgs.zlib pkgs.openssl ]}"
          ];
        };
      };
    };
}
