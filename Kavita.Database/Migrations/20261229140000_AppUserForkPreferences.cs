using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kavita.Database.Migrations
{
    /// <summary>
    /// Written by hand and not part of the model snapshot, which upstream changes with every migration of its own
    /// </summary>
    [DbContext(typeof(DataContext))]
    [Migration("20261229140000_AppUserForkPreferences")]
    public class AppUserForkPreferences : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "AppUserForkPreferences",
                columns: table => new
                {
                    AppUserPreferencesId = table.Column<int>(type: "INTEGER", nullable: false),
                    SpeechVoice = table.Column<string>(type: "TEXT", nullable: true),
                    SpeechRate = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AppUserForkPreferences", x => x.AppUserPreferencesId);
                    table.ForeignKey(
                        name: "FK_AppUserForkPreferences_AppUserPreferences_AppUserPreferencesId",
                        column: x => x.AppUserPreferencesId,
                        principalTable: "AppUserPreferences",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "AppUserForkPreferences");
        }
    }
}
